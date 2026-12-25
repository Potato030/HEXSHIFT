import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice } from '../../shared/types';
import { pushEvent, type HistoryItem } from './history';
export type Notify = (notice: Notice) => void;

export function useNotifications() {
  const [notice, setNotice] = useState<Notice | null>(null);
  const [events, setEvents] = useState<HistoryItem[]>([]);
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showNotice = useCallback((next: Notice) => {
    const entry = { ...next, time: Date.now() };
    setEvents((previous) => pushEvent(previous, entry));
    setNotice(next);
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
