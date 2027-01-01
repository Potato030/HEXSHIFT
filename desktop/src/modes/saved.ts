import type { Feature, ModePreset, ModeSource, Snapshot } from '../../shared/types';

export function persistent(f: Feature) {
  return f.mode === 'external' && f.targets == null && (f.kind === 'modifier' || f.kind === 'toggle');
}

function valid(f: Feature, value: number) {
  return Number.isFinite(value) && value >= f.min && value <= f.max &&
    (f.kind === 'toggle' ? value === 0 || value === 1 : value !== 0);
}

// Display held effects in a file preview but never offer to apply them.
export function modeRows(state: Snapshot, values: Record<string, number>) {
  return state.features
    .filter((f) => f.game === state.game && persistent(f) &&
      Object.hasOwn(values, f.id) && valid(f, values[f.id]))
    .map((f) => ({
      feature: f,
      value: values[f.id],
      available: !!(state.offline && state.connected && !state.scanning && !state.resuming &&
        state.processId > 0 && state.country && f.ready && !f.enabled &&
        f.status !== 'experimental-validation-hold'),
    }));
}

export function savedEffects(state: Snapshot | null) {
  const saved = state?.settings.savedModes;
  return !state || !saved ? [] :
    modeRows(state, saved).filter((row) => row.feature.status !== 'experimental-validation-hold');
}

export function exportValues(state: Snapshot, source: ModeSource): Record<string, number> {
  if (source === 'saved') {
    const remembered = state.settings.savedModes ?? {};
    return Object.fromEntries(modeRows(state, remembered).map(({ feature, value }) => [feature.id, value]));
  }
  if (!state.connected || !state.offline || state.resuming || state.scanning) return {};
  return Object.fromEntries(state.features
    .filter((f) => f.game === state.game && persistent(f) && f.enabled &&
      f.appliedValue != null && valid(f, f.appliedValue))
    .map((f) => [f.id, f.appliedValue!]));
}

export function sameValues(a: Record<string, number>, b: Record<string, number>) {
  return Object.keys(a).length === Object.keys(b).length &&
    Object.entries(a).every(([key, value]) => Object.hasOwn(b, key) && value === b[key]);
}

export function loadChoices(state: Snapshot, files: ModePreset[]) {
  const remembered = exportValues(state, 'saved');
  const choices = files.filter((file) => file.game === state.game)
    .map((file) => ({ name: file.name, values: file.values, file: file.name }));
  if (!Object.keys(remembered).length) return choices;
  // A saved file matching local memory already represents the same choice.
  // Preserve every named file, even when several have the same effects.
  const match = choices.findIndex((item) => sameValues(item.values, remembered));
  if (match < 0) return [{ name: '최근 기억한 설정', values: remembered, file: null }, ...choices];
  if (match > 0) choices.unshift(...choices.splice(match, 1));
  return choices;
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
