import type { Context } from '../controlModel';
import { isTrainer } from '../catalog';

export function GameVersion({ ctx }: { ctx: Context }) {
  const { game, state, incompatible } = ctx;
  const profile = state?.buildProfile;
  const rows = state?.features.filter((f) => f.game === game) ?? [];
  const held = rows.filter((f) => f.status === 'experimental-validation-hold').length;
  const ready = profile?.resourceIds?.length;
  if (!incompatible && isTrainer(game) && ready == null) return null;
  return (
    <div className="game-version">
      {incompatible ? (
        <strong>연결 미지원 · 게임만 실행</strong>
      ) : !isTrainer(game) ? (
        <strong>치트 미구현</strong>
      ) : (
        <>
          <strong>Steam 빌드 {profile?.steamBuild}</strong>
          <div>
            지원 기능 {ready}개{held > 0 && ' · 재검증 대기 ' + held + '개'}
          </div>
        </>
      )}
    </div>
  );
}
