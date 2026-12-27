import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice } from '../../shared/types';
import { pushEvent, type HistoryItem } from './history';
export type Notify = (notice: Notice) => void;

const engineErrorPrefix = "Error invoking remote method 'engine:request': Error: ";

export function resolveNotice(next: Notice, previous?: Notice | null): Notice {
  if (!next.error || !next.message.startsWith(engineErrorPrefix)) return next;
  const message = next.message.slice(engineErrorPrefix.length);
  // The engine can send a more specific notice just before the IPC request rejects.
  if (previous?.error && previous.message === message) return previous;
  return { ...next, message };
}

export function useNotifications() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [events, setEvents] = useState<HistoryItem[]>([]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = useCallback((next: Notice) => {
    const time = Date.now();
    setEvents((previous) => {
      const first = previous[0];
      const recent = first && time - first.time < 1500 ? first : null;
      return pushEvent(previous, { ...resolveNotice(next, recent), time });
    });
    setNotice((current) => resolveNotice(next, current));
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    if (!next.error) noticeTimer.current = setTimeout(() => setNotice(null), 5000);
  }, []);
  const report = useCallback(
    (error: unknown) =>
      showNotice({
        heading: '요청을 완료하지 못했어요',
        message: error instanceof Error ? error.message : String(error),
        error: true,
      }),
    [showNotice]
  );

  useEffect(() => {
    const unsubscribe = window.hexshift?.subscribe((event) => {
      if (event.event === 'notice') showNotice(event.data);
    });
    return () => {
      unsubscribe?.();
      if (noticeTimer.current) clearTimeout(noticeTimer.current);
    };
  }, [showNotice]);
  return { notice, setNotice, showNotice, report, events, clearEvents: () => setEvents([]) };
}
