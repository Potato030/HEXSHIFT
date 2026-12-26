import { useCallback, useEffect, useRef, useState } from 'react';
import { disconnectedSnapshot, type Snapshot } from '../model';
import type { Run, Report } from '../controlModel';
import type { Notify } from '../notifications/useNotifications';
const bridge = window.hexshift;
function isSnapshot(value: unknown): value is Snapshot {
  return !!value && typeof value === 'object' && Array.isArray((value as Snapshot).features);
}

export function useEngine(showNotice: Notify, report: Report) {
  const [snapshot, renderSnapshot] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState(0);
  const [startupError, setStartupError] = useState('');
  const snapshotRef = useRef(snapshot);
  const revision = useRef(0);
  const setSnapshot = useCallback((next: Snapshot) => {
    if (next.revision !== undefined && next.revision < revision.current) return snapshotRef.current;
    revision.current = next.revision ?? revision.current;
    snapshotRef.current = next;
    renderSnapshot(next);
    setStartupError('');
    return next;
  }, []);
  const run = useCallback<Run>(
    async (method, params) => {
      const blocksActions = !['snapshot', 'setValue', 'setPinned', 'setPreferences', 'setHotkey'].includes(
        method
      );
      if (blocksActions) setPending((p) => p + 1);
      try {
        const result = await bridge.request(method, params);
        if (isSnapshot(result)) {
          return setSnapshot(result);
        }
        if (method === 'diagnostics' && result && typeof result === 'object')
          showNotice({
            heading: '진단 저장 완료',
            message: String((result as { path: string }).path),
            error: false,
          });
        return snapshotRef.current;
      } catch (error) {
        report(error);
        return null;
      } finally {
        if (blocksActions) setPending((p) => Math.max(0, p - 1));
      }
    },
    [report, showNotice, setSnapshot]
  );
  useEffect(() => {
    if (!bridge) {
      setStartupError('데스크톱 연결을 사용할 수 없습니다. HEXSHIFT 실행 파일로 시작해 주세요.');
      return;
    }
    let active = true;
    bridge
      .request('snapshot')
      .then((value) => {
        if (active && isSnapshot(value)) setSnapshot(value);
      })
      .catch((error) => {
        if (active) setStartupError(String(error));
      });
    const unsubscribe = bridge.subscribe((event) => {
      if (!active) return;
      if (event.event === 'state' && isSnapshot(event.data)) {
        setSnapshot(event.data);
      }
      if (event.event === 'engineError' || event.event === 'engine-error') {
        const message =
          event.data && typeof event.data === 'object' && 'message' in event.data
            ? String(event.data.message)
            : String(event.data);
        revision.current = event.data?.revision ?? revision.current;
        const previous = snapshotRef.current;
        snapshotRef.current = previous ? disconnectedSnapshot(previous, message) : null;
        renderSnapshot(snapshotRef.current);
        setStartupError(message);
        setPending(0);
        report(new Error(message));
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [report, setSnapshot]);
  const retry = () => {
    void bridge.request('snapshot').then((value) => {
      if (isSnapshot(value)) setSnapshot(value);
    }).catch(error => setStartupError(String(error)));
  };
  return {
    snapshot,
    setSnapshot,
    run,
    startupError,
    retry,
    busy: pending > 0 || !!snapshot?.busy || !!snapshot?.scanning,
  };
}
