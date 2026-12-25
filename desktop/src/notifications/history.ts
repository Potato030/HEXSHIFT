import type { Notice } from '../../shared/types';
export type HistoryItem = Notice & { time: number };
export function pushEvent(previous: HistoryItem[], entry: HistoryItem) {
  const first = previous[0];
  if (
    first &&
    entry.heading === first.heading &&
    entry.message === first.message &&
    entry.time - first.time < 1500
  )
    return previous;
  return [entry, ...previous].slice(0, 30);
}
