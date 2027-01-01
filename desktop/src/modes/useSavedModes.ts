import { useState, useEffect, useRef } from 'react';
import type { GameId, Snapshot } from '../../shared/types';
import type { Run } from '../controlModel';
import type { Notify } from '../notifications/useNotifications';
import { connectionId, pendingReviewId, savedEffects } from './saved';

export function useSavedModes(
  snapshot: Snapshot | null,
  game: GameId,
  busy: boolean,
  blocked: boolean,
  run: Run,
  showNotice: Notify
) {
  const [review, setReview] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const lastConnection = useRef('');

  const working = busy || restoring;
  const sessionId = connectionId(snapshot);
  const available = savedEffects(snapshot).some((row) => row.available);
  useEffect(() => {
    if (review !== null && review !== sessionId && !restoring) setReview(null);
    if (!sessionId) {
      lastConnection.current = pendingReviewId(snapshot, lastConnection.current);
      return;
    }

    if (lastConnection.current === sessionId || working || blocked) return;
    if (!available && snapshot?.canRetryLink) return;
    lastConnection.current = sessionId;
    if (available) setReview(sessionId);
  }, [snapshot, sessionId, review, working, blocked, restoring, available]);
  async function restore(selected: string[]) {
    if (!snapshot || !sessionId || working || sessionId !== review || !selected.length) return;
    setRestoring(true);
    try {
      let latest = snapshot;
      for (const id of selected) {
        if (
          connectionId(latest) !== review ||
          !savedEffects(latest).some((row) => row.available && row.feature.id === id)
        )
          return;
        const next = await run('restoreSavedMode', {
          id,
          game,
          processId: snapshot.processId,
          country: snapshot.country,
        });
        if (!next) return;
        latest = next;
      }
      setReview(null);
      showNotice({
        heading: '모드 복원 완료',
        message: '지속 기능 ' + selected.length + '개 적용',
        error: false,
      });
    } finally {
      setRestoring(false);
    }
  }

  return { sessionId, review, setReview, restoring, restore, working };
}
