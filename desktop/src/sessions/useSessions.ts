import { useEffect, useState } from 'react';
import type { GameId } from '../../shared/types';
import { nextSessions, type Session } from './history';
export function useSessions(game: GameId, sessionId: string) {
  const [sessions, setSessions] = useState<Session[]>([]);
  useEffect(() => {
    const now = Date.now();
    setSessions((previous) => nextSessions(previous, sessionId ? game : null, now));
  }, [game, sessionId]);
  return { sessions, clearSessions: () => setSessions((list) => list.filter((s) => !s.end)) };
}
