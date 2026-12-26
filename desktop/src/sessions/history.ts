import type { GameId } from '../../shared/types';
export type Session = { game: GameId; start: number; end?: number };
export function nextSessions(previous: Session[], active: GameId | null, now: number): Session[] {
  const first = previous[0];
  if (first && first.end == null && active === first.game) return previous;
  const history = first && first.end == null ? [{ ...first, end: now }, ...previous.slice(1)] : previous;
  return active ? [{ game: active, start: now }, ...history].slice(0, 20) : history;
}
