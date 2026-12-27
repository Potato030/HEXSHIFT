import { useEffect, useState } from 'react';
import type { Feature, GameId } from '../../shared/types';
import { describeEffect, inputLimits } from './featureEffects';

// A hover temporarily takes precedence over the last selection in this list.
export function useFeatureHelp(game: GameId) {
  const [selected, setSelected] = useState<string>();
  const [preview, setPreview] = useState<string>();
  function select(id?: string) {
    setPreview(undefined);
    setSelected(id);
  }
  useEffect(() => {
    select();
    const close = (e: KeyboardEvent) => {
      if (e.key === 'Escape') select();
    };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [game]);
  return {
    active: preview ?? selected,
    select,
    toggle: (id: string) => select(selected === id ? undefined : id),
    preview: (id: string) => setPreview(id),
    leave: (id: string) => setPreview(current => current === id ? undefined : current),
  };
}

export function FeatureEffect({ id, feature, value, editing }: {
  id: string;
  feature: Feature;
  value: number;
  editing: boolean;
}) {
  const line = describeEffect(feature, value);
  const limits = inputLimits(feature);
  return (
    <div id={id} className="feature-effect" aria-live="polite" aria-atomic="true">
      {editing ? (
        <div className="effect-limits">
          <span>범위 <b>{limits.range}</b></span>
          <span>조절 단위 <b>{limits.step}</b></span>
        </div>
      ) : (
        <div>{line.before}{line.amount && <strong>{line.amount}</strong>}{line.after}</div>
      )}
      {feature.warning && <div className="feature-effect-warning">{feature.warning}</div>}
    </div>
  );
}
