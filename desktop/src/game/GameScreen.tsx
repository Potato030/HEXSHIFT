import { useMemo } from 'react';
import type { Workspace } from '../app/useWorkspace';
import { definition, isTrainer } from '../catalog';
import { visibleFeatures } from '../model';
import { playHint } from '../play/labels';
import { PlayControl } from '../play/PlayControl';
import { GameToolbar } from './GameToolbar';
import { GameFacts } from './GameFacts';
import { FeatureRow } from './FeatureRow';
import { Icon } from '../Icon';
type Props = Pick<
  Workspace,
  | 'snapshot'
  | 'game'
  | 'displayState'
  | 'currentGame'
  | 'controls'
  | 'video'
  | 'setReview'
  | 'sessionId'
  | 'progress'
  | 'setPlayConfirm'
  | 'cancelPlay'
  | 'view'
  | 'navigate'
  | 'working'
  | 'run'
  | 'options'
  | 'change'
  | 'startupError'
  | 'retry'
  | 'scrollRef'
  | 'search'
  | 'collapsed'
  | 'setCollapsed'
  | 'setKeyFeature'
>;
export function GameScreen({
  snapshot,
  game,
  displayState,
  currentGame,
  controls,
  video,
  setReview,
  sessionId,
  progress,
  setPlayConfirm,
  cancelPlay,
  view,
  navigate,
  working,
  run,
  options,
  change,
  startupError,
  retry,
  scrollRef,
  search,
  collapsed,
  setCollapsed,
  setKeyFeature,
}: Props) {
  const profile = displayState?.buildProfile;
  const availableCount = profile?.resourceIds?.length;
  const gameCount = snapshot?.features.filter((f) => f.game === game).length || 0;
  const features = useMemo(
    () => visibleFeatures(displayState?.features || [], game, view, search),
    [displayState, game, view, search]
  );
  const groups = useMemo(
    () =>
      Array.from(new Set(features.map((f) => f.group))).map((group) => ({
        group,
        features: features.filter((f) => f.group === group),
      })),
    [features]
  );
  return (
    <>
      {currentGame.incompatible ? (
        <div className="modifier-session-notice" role="note">
          현재 설치된 게임 버전은 치트 연결을 지원하지 않습니다. 플레이를 누르면 게임만 실행합니다.
        </div>
      ) : availableCount ? (
        <div className="modifier-session-notice build-support" role="note">
          {definition(game).initials} 빌드 {profile?.steamBuild} · 직접 연결 {availableCount}개 지원 ·{' '}
          {gameCount - availableCount}개 재검증 대기 · 오프라인 싱글플레이 전용
        </div>
      ) : (
        definition(game).notice && (
          <div className="modifier-session-notice" role="note">
            {definition(game).notice}
          </div>
        )
      )}
      <header className="game-header">
        <img className="game-cover" src={currentGame.cover} alt="" />
        <div className="game-heading">
          <h1 title={currentGame.title}>{currentGame.title}</h1>
          {controls && <PlayControl ctx={controls} key={game} />}
        </div>
        {controls && (
          <>
            <GameToolbar key={game} ctx={controls} review={() => setReview(sessionId)} video={video} />
            <GameFacts ctx={controls} />
          </>
        )}
      </header>
      {progress && (
        <div className="play-progress" role="status">
          <span className="spinner small" />
          <span>{playHint(progress)}</span>
          {progress.phase === 'confirm' && (
            <button onClick={() => setPlayConfirm(true)}>싱글플레이 확인</button>
          )}
          <button disabled={progress.phase === 'canceling'} onClick={cancelPlay}>
            대기 취소
          </button>
        </div>
      )}
      <div className="list-toolbar">
        <div className="view-tabs">
          <button className={view === 'custom' ? 'active' : ''} onClick={() => navigate('custom')}>
            전체 기능 <span>{gameCount}</span>
          </button>
          {!!availableCount && (
            <button
              className={'view-supported' + (view === 'supported' ? ' active' : '')}
              onClick={() => navigate('supported')}
            >
              지원 기능 <span>{availableCount}</span>
            </button>
          )}
          <button className={view === 'pinned' ? 'active' : ''} onClick={() => navigate('pinned')}>
            고정한 기능
          </button>
          {view === 'experimental' && <button className="active">테스트 기능</button>}
        </div>
        <label
          className="subtle-check"
          title={snapshot?.settings.hotkeys ? '이 게임의 단축키 사용' : '설정에서 전체 단축키를 켜세요.'}
        >
          <input
            type="checkbox"
            checked={isTrainer(game) && !!snapshot?.settings.hotkeys && !!snapshot.settings.gameHotkeys}
            disabled={!snapshot?.settings.hotkeys || working || !isTrainer(game)}
            onChange={(event) => void run('setGameHotkeys', { game, enabled: event.target.checked })}
          />
          <Icon name="keyboard" size={15} />
          <span>단축키</span>
        </label>
      </div>
      {definition(game).confirmSolo && snapshot && (
        <label className="inline-banner">
          <input
            type="checkbox"
            checked={snapshot.offline || !!options?.rememberSolo.includes(game)}
            disabled={working}
            onChange={(event) => {
              if (!event.target.checked && options?.rememberSolo.includes(game))
                change({ rememberSolo: options.rememberSolo.filter((id) => id !== game) });
              void run('setPreferences', { offline: event.target.checked });
            }}
          />
          비철인 오프라인 싱글플레이에서만 연결합니다.
        </label>
      )}
      {!isTrainer(game) && gameCount > 0 && (
        <div className="inline-banner">
          <Icon name="info" size={16} />
          <span>치트 미구현 · 기능 목록을 미리 볼 수 있습니다. 플레이는 모드 없이 실행됩니다.</span>
        </div>
      )}
      {view === 'experimental' && (
        <div className="inline-banner testing">
          <Icon name="flask" size={16} />
          <span>실제 게임에서 검증 중인 기능입니다. 각 기능의 ⓘ에서 확인 사항을 볼 수 있어요.</span>
        </div>
      )}
      {startupError && (
        <div className="inline-banner error">
          <Icon name="info" size={16} />
          <span>{startupError}</span>
          <button onClick={retry}>다시 시도</button>
        </div>
      )}
      <div className="feature-scroll" ref={scrollRef}>
        {!snapshot && !startupError ? (
          <div className="empty-state">
            <span className="spinner" />
            <h2>트레이너를 준비하고 있어요</h2>
          </div>
        ) : !isTrainer(game) && gameCount === 0 ? (
          <div className="unimplemented" data-testid="unimplemented">
            <div className="plain-mark">
              <Icon name="bolt" size={28} />
            </div>
            <h2>치트 미구현</h2>
          </div>
        ) : groups.length ? (
          groups.map(({ group, features: entries }) => {
            const token = `${game}:${group}`,
              closed = !search && collapsed.has(token);
            return (
              <section key={token} className="feature-group">
                <button
                  className={`group-heading ${closed ? 'collapsed' : ''}`}
                  aria-expanded={!closed}
                  onClick={() =>
                    setCollapsed((previous) => {
                      const next = new Set(previous);
                      next.has(token) ? next.delete(token) : next.add(token);
                      return next;
                    })
                  }
                >
                  <Icon name="chevron" size={13} />
                  <span>{group}</span>
                  <small>{entries.length}</small>
                </button>
                {!closed &&
                  entries.map((feature) => (
                    <FeatureRow
                      key={`${game}:${feature.id}`}
                      feature={feature}
                      working={working}
                      run={run}
                      onHotkey={() => setKeyFeature(feature)}
                    />
                  ))}
              </section>
            );
          })
        ) : (
          <div className="empty-state">
            <Icon name={view === 'pinned' ? 'pin' : 'search'} size={30} />
            <h2>{view === 'pinned' ? '자주 쓰는 기능을 고정해 보세요' : '검색 결과가 없어요'}</h2>
            <p>
              {view === 'pinned'
                ? '기능 오른쪽의 핀을 누르면 여기에 모입니다.'
                : '다른 기능 이름으로 검색해 주세요.'}
            </p>
            <button className="secondary-button" onClick={() => navigate('custom')}>
              전체 기능 보기
            </button>
          </div>
        )}
      </div>
      <footer className="statusbar">
        <span className={snapshot?.busy || snapshot?.scanning ? 'working-text' : ''}>
          {snapshot?.busy || snapshot?.scanning ? (
            <span className="spinner small" />
          ) : (
            <Icon name="link" size={13} />
          )}
          {progress ? playHint(progress) : snapshot?.message || snapshot?.status || '연결 대기'}
        </span>
        <span className="statusbar-end">
          {snapshot?.connected ? '연결됨 · ' + snapshot.country : progress ? '실행 대기' : '연결 대기'}
        </span>
      </footer>
    </>
  );
}
