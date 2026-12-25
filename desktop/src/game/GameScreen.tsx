import { useLayoutEffect, useMemo, useRef } from 'react';
import type { Workspace } from '../app/useWorkspace';
import { isTrainer } from '../catalog';
import type { Feature } from '../model';
import { featureGroups } from './featureGroups';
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
  const groups = useMemo(
    () => featureGroups(displayState?.features ?? [], game, search),
    [displayState?.features, game, search]
  );
  const hasRows = displayState?.features.some((feature) => feature.game === game);
  const focusPin = useRef<{ game: typeof game; id: string; pinned: boolean } | null>(null);

  // A refresh may arrive before the row moves. Restore focus only after
  // the move, and only if the user hasn't focused another control.
  useLayoutEffect(() => {
    const pending = focusPin.current;
    if (!pending) return;
    const button = scrollRef.current?.querySelector<HTMLButtonElement>(
      `[data-feature="${CSS.escape(pending.id)}"] .pin-button`
    );
    if (!button || pending.game !== game) {
      focusPin.current = null;
      return;
    }
    if (button.ariaPressed !== String(pending.pinned)) return;
    focusPin.current = null;
    if (document.activeElement === document.body) button.focus();
  }, [game, groups, scrollRef]);

  function togglePin(feature: Feature, keyboard: boolean) {
    const target = game + ':' + (feature.pinned ? 'group:' + feature.group : 'pinned');
    if (collapsed.has(target)) {
      setCollapsed((previous) => {
        const next = new Set(previous);
        next.delete(target);
        return next;
      });
    }
    const next = { id: feature.id, pinned: !feature.pinned };
    const pending = keyboard ? { game, ...next } : null;
    focusPin.current = pending;
    void run('setPinned', next).then((result) => {
      if (!result && focusPin.current === pending) focusPin.current = null;
    });
  }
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
          {progress.phase === 'confirm' && <button onClick={() => setPlayConfirm(true)}>확인</button>}
          <button disabled={progress.phase === 'canceling'} onClick={cancelPlay}>
            대기 취소
          </button>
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
            <h2>준비 중</h2>
          </div>
        ) : !isTrainer(game) && !hasRows ? (
          <div className="unimplemented" data-testid="unimplemented">
            <div className="plain-mark">
              <Icon name="bolt" size={28} />
            </div>
            <h2>치트 미구현</h2>
          </div>
        ) : groups.length ? (
          groups.map(({ key, label, entries }, index) => {
            const token = game + ':' + key;
            const closed = !search.trim() && collapsed.has(token);
            return (
              <section key={token} className="feature-group" data-section={key}>
                <div className="feature-heading-row">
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
                    {key === 'pinned' && <Icon name="pin" size={14} />}
                    <span>{label}</span>
                    <small>{entries.length}</small>
                  </button>
                  {index === 0 && isTrainer(game) && (
                    <label
                      className="subtle-check"
                      title={
                        snapshot?.settings.hotkeys
                          ? '이 게임의 단축키 사용'
                          : '설정에서 전체 단축키를 켜세요.'
                      }
                    >
                      <input
                        type="checkbox"
                        checked={!!snapshot?.settings.hotkeys && !!snapshot.settings.gameHotkeys}
                        disabled={!snapshot?.settings.hotkeys || working}
                        onChange={(event) =>
                          void run('setGameHotkeys', { game, enabled: event.target.checked })
                        }
                      />
                      <Icon name="keyboard" size={15} />
                      <span>단축키</span>
                    </label>
                  )}
                </div>
                {!closed &&
                  entries.map((feature) => (
                    <FeatureRow
                      key={`${game}:${feature.id}`}
                      feature={feature}
                      working={working}
                      run={run}
                      onHotkey={(decrease) => setKeyFeature({ feature, decrease })}
                      onPin={(keyboard) => togglePin(feature, keyboard)}
                    />
                  ))}
              </section>
            );
          })
        ) : (
          <div className="empty-state">
            <Icon name="search" size={30} />
            <h2>검색 결과가 없습니다</h2>
            <button className="secondary-button" onClick={() => navigate('custom')}>
              검색 지우기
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
