import type { Snapshot, BuildProfile } from '../shared/types';
import { definition } from './catalog';
export type { GameId, Feature, Snapshot, Notice } from '../shared/types';
export { games } from './catalog';
export { hotkeyFromEvent } from './hotkeys/bindings';
export { formatValue, precision, steppedValue, boundedValue } from './game/values';
export type View = 'custom' | 'library';
// While the game is closed, preview the selected installation's capabilities.
// A running session always takes precedence over the last library refresh.
export function previewBuild(state: Snapshot | null, installed?: BuildProfile): Snapshot | null {
  if (
    !state ||
    !definition(state.game).profile ||
    state.connected ||
    state.buildProfile ||
    !installed?.resourceIds
  )
    return state;
  const available = new Set(installed.resourceIds);
  return {
    ...state,
    buildProfile: installed,
    features: state.features.map((f) =>
      f.game !== state.game || available.has(f.id)
        ? f
        : {
            ...f,
            ready: false,
            enabled: false,
            status: 'experimental-validation-hold',
            hint: definition(state.game).assistedLaunch
              ? '국가를 불러오기 전에 플레이를 누르세요.'
              : 'Steam 빌드 ' + installed.steamBuild + '에서 재검증 대기 중입니다. 기존 단축키와 저장값은 유지됩니다.',
          }
    ),
  };
}
export function disconnectedSnapshot(snapshot: Snapshot, message: string): Snapshot {
  return {
    ...snapshot,
    buildProfile: null,
    connected: false,
    busy: false,
    scanning: false,
    status: '트레이너 연결 끊김',
    message,
    features: snapshot.features.map((feature) => ({ ...feature, ready: false })),
  };
}
