import type { Snapshot } from '../../shared/types';
export function savedEffects(state: Snapshot | null) {
  const saved = state?.settings.savedModes;
  if (!state || !saved) return [];
  return state.features
    .filter(
      (f) =>
        f.game === state.game &&
        f.mode === 'external' &&
        f.status !== 'experimental-validation-hold' &&
        ((f.kind === 'modifier' && f.targets == null) || f.kind === 'toggle') &&
        Object.hasOwn(saved, f.id) &&
        Number.isFinite(saved[f.id]) &&
        saved[f.id] >= f.min &&
        saved[f.id] <= f.max
    )
    .map((f) => ({
      feature: f,
      value: saved[f.id],
      available: !!(
        state.offline &&
        state.connected &&
        state.processId > 0 &&
        state.country &&
        f.ready &&
        !f.enabled
      ),
    }));
}
export function connectionId(state: Snapshot | null) {
  return state?.connected ? [state.game, state.processId, state.country].join('/') : '';
}
