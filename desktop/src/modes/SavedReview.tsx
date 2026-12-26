import { useState } from 'react';
import type { Snapshot } from '../../shared/types';
import { savedEffects } from './saved';
import { formatValue } from '../game/values';
export function SavedReview({
  state,
  working,
  restoring,
  close,
  restore,
}: {
  state: Snapshot;
  working: boolean;
  restoring: boolean;
  close: () => void;
  restore: (ids: string[]) => Promise<void>;
}) {
  const rows = savedEffects(state);
  const [skipped, set] = useState<string[]>([]);
  const ids = rows
    .filter((row) => row.available && !skipped.includes(row.feature.id))
    .map((row) => row.feature.id);
  return (
    <>
      <p className="modal-description">
        {state.connected
          ? '현재 국가 ' + state.country + '에 복원할 항목을 선택하세요. 이미 켜진 기능은 유지됩니다.'
          : '게임에 연결하면 복원할 항목을 선택할 수 있습니다.'}
      </p>
      <div className="saved-review">
        {rows.map(({ feature: f, value, available }) => (
          <label key={f.id}>
            {state.connected && (
              <input
                type="checkbox"
                checked={ids.includes(f.id)}
                disabled={!available || working}
                onChange={() =>
                  set((list) => (list.includes(f.id) ? list.filter((v) => v !== f.id) : list.concat(f.id)))
                }
              />
            )}
            <span>{f.label}</span>
            <b>{f.enabled ? '적용 중' : f.kind === 'toggle' ? '켜짐' : formatValue(value, f.step)}</b>
          </label>
        ))}
      </div>
      <div className="review-actions">
        <button className="fine-button" disabled={restoring} onClick={close}>
          {state.connected ? '건너뛰기' : '닫기'}
        </button>
        {state.connected && (
          <button
            className="fine-button primary"
            disabled={working || !ids.length}
            onClick={() => void restore(ids)}
          >
            {restoring ? '적용 중…' : ids.length + '개 복원'}
          </button>
        )}
      </div>
    </>
  );
}
