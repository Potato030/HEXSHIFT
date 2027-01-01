import { useState, useEffect, useRef } from 'react';
import type { GameId, ModeLibrary, ModePreset, ModeSource, Snapshot } from '../../shared/types';
import type { Run } from '../controlModel';
import type { Notify } from '../notifications/useNotifications';
import { connectionId, pendingReviewId, savedEffects, persistent, modeRows, sameValues } from './saved';

const empty: ModeLibrary = { presets: [], invalid: 0 };
export type ModePage = 'load' | 'export';

export function modeError(error: unknown) {
  return error instanceof Error
    ? error.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '')
    : '모드 파일을 확인하세요.';
}

export function useSavedModes(
  snapshot: Snapshot | null,
  game: GameId,
  busy: boolean,
  blocked: boolean,
  run: Run,
  showNotice: Notify
) {
  const [review, setReview] = useState<string | null>(null);
  const [page, setPage] = useState<ModePage>('load');
  const [restoring, setRestoring] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const lastConnection = useRef('');
  const sessionId = connectionId(snapshot);
  const working = busy || restoring;
  const supported = !!snapshot?.features.some((f) => f.game === game && persistent(f));
  const readFiles = supported && (!!sessionId || (review !== null && page === 'load'));
  const key = JSON.stringify([game, sessionId, refresh]);
  const [library, setLibrary] = useState<{ key: string; data: ModeLibrary; error?: string }>();
  const loaded = library?.key === key ? library : undefined;
  const latest = useRef(snapshot);
  latest.current = snapshot;

  // Never enumerate Documents on a heartbeat or change of a numeric value.
  useEffect(() => {
    if (!readFiles) {
      setLibrary(undefined);
      return;
    }
    let current = true;
    window.hexshift.modePresets.list(game).then(
      (data) => { if (current) setLibrary({ key, data }); },
      (error) => { if (current) setLibrary({ key, data: empty, error: modeError(error) }); }
    );
    return () => { current = false; };
  }, [game, key, readFiles]);

  useEffect(() => {
    if (review !== null && review !== sessionId && !restoring) setReview(null);
    if (!sessionId || !snapshot) {
      lastConnection.current = pendingReviewId(snapshot, lastConnection.current);
      return;
    }
    if (!loaded || lastConnection.current === sessionId || working || blocked || review !== null) return;
    const available = savedEffects(snapshot).some((row) => row.available) ||
      loaded.data.presets.some((file) => file.game === game && modeRows(snapshot, file.values).some((r) => r.available));
    if (!available && snapshot.canRetryLink) return;
    lastConnection.current = sessionId;
    if (available) {
      setPage('load');
      setReview(sessionId);
    }
  }, [snapshot, game, sessionId, review, working, blocked, restoring, loaded]);

  function refreshModes() { setRefresh((n) => n + 1); }
  function openModes(next: ModePage) {
    if (working) return;
    if (next === 'load') refreshModes();
    lastConnection.current = sessionId;
    setPage(next);
    setReview(sessionId);
  }

  async function savePreset(preset: ModePreset, source: ModeSource) {
    if (working || review !== sessionId) return;
    setRestoring(true);
    try {
      const saved = await window.hexshift.modePresets.save(preset, source);
      refreshModes();
      setReview(null);
      showNotice({ heading: '모드 내보내기 완료', message: saved.name + '.hxm', error: false });
    } finally { setRestoring(false); }
  }

  async function restore(selected: string[], file: ModePreset | null) {
    if (!snapshot || !sessionId || working || sessionId !== review || !selected.length) return;
    setRestoring(true);
    try {
      if (file) {
        if (file.game !== game) throw Error('다른 게임의 모드입니다.');
        const checked = await window.hexshift.modePresets.open(game, file.name);
        if (checked.game !== game || !sameValues(file.values, checked.values))
          throw Error('모드 파일이 바뀌었습니다. 목록을 새로고침하세요.');
      }
      let current = latest.current;
      let applied = 0;
      for (const id of selected) {
        if (!current || connectionId(current) !== review) break;
        const rows = file ? modeRows(current, file.values) : savedEffects(current);
        if (!rows.some((row) => row.available && row.feature.id === id)) break;
        const target = { id, game, processId: snapshot.processId, country: snapshot.country };
        current = file
          ? await run('restorePresetMode', { ...target, value: file.values[id] })
          : await run('restoreSavedMode', target);
        if (!current) break;
        ++applied;
      }
      if (applied < selected.length) throw Error(applied + '/' + selected.length + '개 적용 · 남은 항목을 확인하세요.');
      setReview(null);
      showNotice({ heading: '모드 불러오기 완료', message: '지속 기능 ' + applied + '개 적용', error: false });
    } finally { setRestoring(false); }
  }

  return {
    sessionId, review, setReview, restoring, restore, working, openModes, savePreset,
    modePage: page, modeLibrary: loaded?.data, modeLoadError: loaded?.error, refreshModes,
  };
}
