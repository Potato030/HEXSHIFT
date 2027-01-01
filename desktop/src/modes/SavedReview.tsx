import { useEffect, useState } from 'react';
import type { ModeSource, Snapshot } from '../../shared/types';
import type { Workspace } from '../app/useWorkspace';
import { titleFor } from '../catalog';
import { Icon } from '../Icon';
import { formatValue } from '../game/values';
import { exportValues, loadChoices, modeRows, sameValues } from './saved';
import { modeError } from './useSavedModes';
import './presets.css';

type Props = Pick<Workspace, 'modePage' | 'modeLibrary' | 'modeLoadError' | 'refreshModes' |
  'working' | 'restoring' | 'restore' | 'savePreset' | 'lastModeName'> & {
  state: Snapshot;
  close: () => void;
};

type Choice = { name: string; values: Record<string, number>; file: string | null; source?: ModeSource };

function exportChoices(state: Snapshot): Choice[] {
  const active = exportValues(state, 'active');
  const saved = exportValues(state, 'saved');
  const choices: Choice[] = [];
  if (Object.keys(active).length) choices.push({ name: '현재 적용 중', values: active, file: null, source: 'active' });
  if (Object.keys(saved).length && !sameValues(active, saved))
    choices.push({ name: '최근 기억한 설정', values: saved, file: null, source: 'saved' });
  return choices;
}

const bridge = window.hexshift?.modePresets;

export function SavedReview({
  modePage, modeLibrary, modeLoadError, refreshModes, state, working, restoring, close,
  restore, savePreset, lastModeName,
}: Props) {
  const exporting = modePage === 'export';
  const [current, select] = useState<string>();
  const [skipped, skip] = useState<string[]>([]);
  const [filename, setFilename] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const busy = working || pending;
  const loading = !exporting && !modeLibrary;
  const choices: Choice[] = exporting
    ? exportChoices(state)
    : loadChoices(state, modeLibrary?.presets ?? [], lastModeName);
  const key = (item: Choice) => item.file ? 'file:' + item.file : item.source ?? 'saved';
  const first = !exporting && state.connected
    ? choices.find((item) => modeRows(state, item.values).some((row) => row.available))
    : null;
  const selected = current === undefined ? first ?? choices[0] : choices.find((item) => key(item) === current);
  const initialKey = !loading && selected ? key(selected) : undefined;
  // Applying a row changes feature availability. Keep the reviewed file
  // selected, including during a partial restore or a connection retry.
  useEffect(() => {
    if (current === undefined && initialKey !== undefined) select(initialKey);
  }, [current, initialKey]);
  const file = selected?.file ? { game: state.game, name: selected.file, values: selected.values } : null;
  const rows = selected ? modeRows(state, selected.values) : [];
  const excluded = selected ? Object.keys(selected.values).length - rows.length : 0;
  const available = rows.filter((row) => exporting || row.available).map((row) => row.feature.id);
  const ids = available.filter((id) => !skipped.includes(id));
  const choosing = exporting || state.connected;
  const cleanName = filename.trim().replace(/\.hxm$/i, '').trim();
  const invalid = modeLibrary?.invalid ?? 0;

  function choose(id?: string) {
    select(id);
    skip([]);
    setError('');
  }

  async function action(work: () => Promise<void>) {
    if (busy) return;
    setPending(true);
    setError('');
    try { await work(); }
    catch (e) { setError(modeError(e)); }
    finally { setPending(false); }
  }

  async function importFile() {
    const imported = await bridge.importFile(state.game);
    if (!imported) return;
    choose('file:' + imported.name);
    refreshModes();
  }

  async function submit() {
    if (!selected || !ids.length || loading) return;
    if (!exporting) return restore(ids, file);
    const values = Object.fromEntries(ids.map((id) => [id, selected.values[id]]));
    await savePreset({ game: state.game, name: cleanName, values }, selected.source!);
  }

  return (
    <div className="mode-library" data-page={modePage} aria-busy={busy || loading}>
      <div className="mode-context">
        <span>{titleFor(state.game)}{state.connected && state.country ? ' · ' + state.country : ''}</span>
        <button className="mode-folder" disabled={busy} aria-label="저장 폴더 열기"
          onClick={() => void action(() => bridge.folder(state.game))}>
          <Icon name="folder" size={15} />저장 폴더 열기
        </button>
      </div>
      {exporting && (
        <label className="mode-filename">
          <Icon name="file" size={18} />
          <input type="text" placeholder="파일 이름" aria-label="파일 이름" maxLength={100}
            autoComplete="off" spellCheck={false} value={filename} disabled={busy}
            onChange={(e) => { setFilename(e.target.value); setError(''); }} />
          <span>.hxm</span>
        </label>
      )}
      <div className="mode-panes">
        <div className="mode-sources">
          <div className="mode-heading">
            <strong>{exporting ? '저장할 설정' : '저장 목록'}</strong>
            {!exporting && (
              <button className="icon-button" aria-label="목록 새로고침" data-tooltip="목록 새로고침"
                disabled={busy || loading} onClick={() => { choose(); refreshModes(); }}>
                <Icon name="update" size={15} />
              </button>
            )}
          </div>
          <div className="mode-choices">
            {choices.map((item) => (
              <button key={key(item)} type="button" className="mode-choice" disabled={busy || loading}
                aria-pressed={selected === item} onClick={() => choose(key(item))}>
                <Icon name={item.file ? (item.file === lastModeName ? 'clock' : 'file') : item.source === 'active' ? 'bolt' : 'clock'} size={16} />
                <span>{item.name}</span>
                <small>{Object.keys(item.values).length}</small>
              </button>
            ))}
            {!choices.length && <p className="mode-empty">{loading ? '읽는 중…' : '저장한 설정이 없습니다.'}</p>}
          </div>
          {!exporting && (
            <div className="mode-file-actions">
              <button disabled={busy || loading} onClick={() => void action(importFile)}>
                <Icon name="plus" size={15} />파일에서 가져오기
              </button>
            </div>
          )}
        </div>
        <div className="mode-preview">
          <div className="mode-heading">
            <strong>지속 기능 <span>{rows.length}</span></strong>
            {choosing && available.length > 0 && (
              <button className="mode-all" disabled={busy || loading}
                onClick={() => skip(ids.length === available.length ? available : [])}>
                {ids.length === available.length ? '전체 해제' : '전체 선택'}
              </button>
            )}
          </div>
          <div className="saved-review">
            {rows.map(({ feature: f, value, available: ready }) => (
              <label key={f.id} data-blocked={choosing && !exporting && !ready}>
                {choosing && (
                  <input type="checkbox" checked={ids.includes(f.id)} aria-label={f.label}
                    disabled={busy || loading || (!exporting && !ready)} onChange={() =>
                      skip((list) => list.includes(f.id) ? list.filter((i) => i !== f.id) : list.concat(f.id))} />
                )}
                <span>{f.label}</span>
                {state.connected && !exporting && !ready && <small>{f.enabled ? '적용 중' : '사용 불가'}</small>}
                <b>{f.kind === 'toggle' ? '켜짐' : formatValue(value, f.step) + (f.unitLabel || '')}</b>
              </label>
            ))}
            {!rows.length && !loading && (
              <p className="mode-empty">{selected ? '지원하는 지속 기능이 없습니다.' : '선택한 설정이 없습니다.'}</p>
            )}
          </div>
        </div>
      </div>
      <div className="mode-feedback" aria-live="polite">
        {error || (!exporting && modeLoadError)
          ? <span role="alert">{error || modeLoadError}</span>
          : (excluded ? '지원하지 않는 항목 ' + excluded + '개 제외'
            : !exporting && invalid ? '열 수 없는 파일 ' + invalid + '개 제외' : '')}
      </div>
      <div className="mode-footer">
        {exporting ? <span>선택한 기능 {ids.length}개</span> : !state.connected && <span>게임 연결 후 적용 가능</span>}
        <div className="review-actions">
          <button className="fine-button" disabled={restoring} onClick={close}>
            {exporting ? '취소' : state.connected ? '건너뛰기' : '닫기'}
          </button>
          {choosing && (
            <button className="fine-button primary" disabled={busy || loading || !ids.length || (exporting && !cleanName)}
              onClick={() => void action(submit)}>
              {restoring ? (exporting ? '저장 중…' : '적용 중…') :
                exporting ? '내보내기' : ids.length + '개 불러오기'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
