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
        !state.scanning &&
        !state.resuming &&
        state.processId > 0 &&
        state.country &&
        f.ready &&
        !f.enabled
      ),
    }));
}
export function connectionId(state: Snapshot | null) {
  return state?.connected && !state.scanning && !state.resuming
    ? [state.game, state.processId, state.country].join('/') : '';
}

// Preserve only the review history during a retry. An interrupted connection
// never authorizes restoring a mode until the host confirms it again.
export function pendingReviewId(state: Snapshot | null, previous: string) {
  if (!state?.processRunning || !state.offline || !(state.resuming || state.scanning)) return '';
  const prefix = `${state.game}/${state.processId}/`;
  return previous.startsWith(prefix) && (!state.country || previous === prefix + state.country)
    ? previous : '';
}
