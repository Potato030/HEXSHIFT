import type { Context } from '../controlModel';
import { definition, pathFor } from '../catalog';
export function GameFacts({ ctx }: { ctx: Context }) {
  const { info, game, state } = ctx;
  const genres = definition(game).genres.join(', ') || '-';
  const minutes = info?.minutes;
  const played = info?.lastPlayed ? new Date(info.lastPlayed * 1000) : null;
  const source =
    ctx.source === 'local' ? '직접 등록' : info?.installed ? 'Steam' : pathFor(state) ? '직접 등록' : '-';
  return (
    <dl className="game-facts" aria-label="게임 정보">
      <div>
        <dt>설치 출처</dt>
        <dd data-tooltip={source} data-tooltip-clipped>
          {source === 'Steam' && (
            <svg
              aria-hidden="true"
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
            >
              <circle cx="16" cy="8" r="5.4" />
              <circle cx="16" cy="8" r="2.5" />
              <circle cx="8" cy="17" r="3.9" />
              <path d="M1 13l7 3.7m1-3.5 2.6-6m.2 10L17 13" />
            </svg>
          )}
          {source}
        </dd>
      </div>
      <div>
        <dt>플레이 시간</dt>
        <dd data-tooltip={minutes == null ? '기록 없음' : minutes >= 60 ? minutes.toLocaleString('ko-KR') + '분' : undefined}>
          {minutes == null
            ? '-'
            : minutes < 60
              ? minutes + '분'
              : Number((minutes / 60).toFixed(1)).toLocaleString('ko-KR') + '시간'}
        </dd>
      </div>
      <div>
        <dt>마지막 플레이</dt>
        <dd data-tooltip={played?.toLocaleString('ko-KR') || '기록 없음'}>
          {played?.toLocaleDateString('ko-KR', { year: 'numeric', month: 'numeric', day: 'numeric' }) || '-'}
        </dd>
      </div>
      <div>
        <dt>장르</dt>
        <dd data-tooltip={genres} data-tooltip-clipped>{genres}</dd>
      </div>
    </dl>
  );
}
