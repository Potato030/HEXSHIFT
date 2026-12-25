import { useMemo } from 'react';
import type { Workspace } from '../app/useWorkspace';
import { isTrainer } from '../catalog';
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
            <h2>준비 중</h2>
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
            <h2>{view === 'pinned' && !search ? '고정한 기능이 없습니다' : '검색 결과가 없습니다'}</h2>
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
