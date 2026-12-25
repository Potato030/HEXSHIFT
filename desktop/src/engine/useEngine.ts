import { useCallback, useEffect, useRef, useState } from 'react';
import { disconnectedSnapshot, type Snapshot } from '../model';
import type { Run, Report } from '../controlModel';
import type { Notify } from '../notifications/useNotifications';
const bridge = window.hexshift;
function isSnapshot(value: unknown): value is Snapshot {
  return !!value && typeof value === 'object' && Array.isArray((value as Snapshot).features);
}

export function useEngine(showNotice: Notify, report: Report) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [pending, setPending] = useState(0);
  const [startupError, setStartupError] = useState('');
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const run = useCallback<Run>(
    async (method, params) => {
      const blocksActions = !['snapshot', 'setValue', 'setPinned', 'setPreferences', 'setHotkey'].includes(
        method
      );
      if (blocksActions) setPending((p) => p + 1);
      try {
        const result = await bridge.request(method, params);
        if (isSnapshot(result)) {
          setSnapshot(result);
          return result;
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
    [report, showNotice]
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
        setStartupError('');
      }
      if (event.event === 'engineError' || event.event === 'engine-error') {
        const message =
          event.data && typeof event.data === 'object' && 'message' in event.data
            ? String(event.data.message)
            : String(event.data);
        setSnapshot((previous) => (previous ? disconnectedSnapshot(previous, message) : previous));
        setStartupError(message);
        setPending(0);
        report(new Error(message));
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [report]);
  const retry = () => {
    setStartupError('');
    void run('snapshot');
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
