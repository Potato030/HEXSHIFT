import { Star } from '../library/Library';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../Icon';
import { definition, isTrainer, titleFor } from '../catalog';
import { MenuAction } from '../ui/Preferences';
import { QuickSettings } from '../settings/QuickSettings';
import type { Context, Menu } from '../controlModel';
import { exportValues, persistent } from '../modes/saved';
import type { ModePage } from '../modes/useSavedModes';
import type { Recording } from '../recording/useRecording';
import './ModeSave.css';

export function GameToolbar({
  ctx,
  openModes,
  modeAuto,
  setModeAuto,
  video,
}: {
  ctx: Context;
  openModes: (page: ModePage) => void;
  modeAuto: boolean;
  setModeAuto: (value: boolean) => void;
  video: Recording | null;
}) {
  const { game, state, working, run } = ctx;
  const [menu, set] = useState<Menu | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const selected = state !== null && state.game === game;
  const supported = selected && isTrainer(game) && state.features.some((f) => f.game === game && persistent(f));
  const canExport = menu === 'save' && !!state && (
    Object.keys(exportValues(state, 'saved')).length > 0 ||
    Object.keys(exportValues(state, 'active')).length > 0
  );
  function close() {
    set(null);
  }
  function toggle(which: Menu) {
    set(which === menu ? null : which);
  }
  useEffect(() => {
    if (!menu) return;
    const saveActions = () => Array.from(
      ref.current?.querySelectorAll<HTMLButtonElement>('.pop-save .menu-action:enabled') ?? []
    );
    if (menu === 'save') saveActions()[0]?.focus({ preventScroll: true });
    const dismiss = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        ref.current?.querySelector<HTMLButtonElement>('[data-trigger][aria-expanded=true]')?.focus();
        close();
      } else if (menu === 'save' && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
        const actions = saveActions();
        const index = actions.findIndex((button) => button === document.activeElement);
        if (index < 0) return;
        e.preventDefault();
        const step = e.key === 'ArrowDown' ? 1 : -1;
        actions[(index + step + actions.length) % actions.length].focus();
      }
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    document.addEventListener('keydown', key);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
      document.removeEventListener('keydown', key);
    };
  }, [menu]);
  const pop = (id: Menu, label: string, body: ReactNode) =>
    menu === id ? (
      <div role="menu" aria-label={label} className={'menu-surface game-pop pop-' + id}>
        {body}
      </div>
    ) : null;
  const go = (fn: () => void) => () => {
    close();
    fn();
  };
  const menuCtx = {
    ...ctx,
    gameTool: ctx.gameTool && {
      ...ctx.gameTool,
      onClick: go(ctx.gameTool.onClick),
      importSave: ctx.gameTool.importSave && go(ctx.gameTool.importSave),
    },
    open: (section: Parameters<Context['open']>[0]) => {
      close();
      ctx.open(section);
    },
    pick: (file?: File) => {
      close();
      ctx.pick(file);
    },
  };
  const trigger = (id: Menu, label: string) => ({
    'data-trigger': id,
    'data-tooltip': label,
    'aria-label': label,
    'aria-expanded': menu === id,
    'aria-haspopup': 'menu' as const,
    onClick: () => toggle(id),
  });
  return (
    <div ref={ref} className="game-actions toolbar">
      <div className="favorite-alert">
        <Star
          on={ctx.options.favorites.includes(game)}
          title={titleFor(game)}
          toggle={go(() => ctx.toggleList('favorites'))}
        />
        <button
          className="game-bell"
          aria-label="이 게임의 알림"
          aria-pressed={!ctx.options.mutedToasts.includes(game)}
          data-tooltip={ctx.options.mutedToasts.includes(game) ? '알림 켜기' : '알림 끄기'}
          onClick={go(() => ctx.toggleList('mutedToasts'))}
        >
          <Icon name="bell" size={18} />
        </button>
      </div>
      <div className="action-anchor">
        <button className="action-circle help-action" {...trigger('gameHelp', '도움말 메뉴')}>
          <span className="help-mark">?</span>
          <span className="help-text">도움말</span>
        </button>
        {pop(
          'gameHelp',
          '게임 도움말',
          <>
            <div className="fly-heading">{titleFor(game)}</div>
            <MenuAction icon="book" title="사용법" on={go(ctx.help)} />
            <MenuAction icon="folder" title="설치 정보" on={go(() => ctx.open('game'))} />
            {definition(game).diagnostics && !state?.buildProfile?.resourceIds && (
              <MenuAction
                icon="download"
                title="현재 연결 진단 저장"
                disabled={!state?.connected || working}
                on={go(() => void run('diagnostics'))}
              />
            )}
            <div className="fly-divider" />
            <MenuAction icon="settings" title="전체 설정" on={go(() => ctx.open('general'))} />
          </>
        )}
      </div>
      <div className="action-anchor">
        <button className="action-circle" {...trigger('options', '게임 설정')}>
          <Icon name="more" size={18} />
        </button>
        {pop('options', '게임 설정', <QuickSettings ctx={menuCtx} />)}
      </div>
      {video && (
        <div className="action-anchor">
          <button
            className={'action-circle' + (video.phase === 'recording' ? ' recording' : '')}
            {...trigger('camera', '게임 녹화')}
          >
            <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
              <rect x="1" y="4" width="16" height="16" rx="3" />
              <path d="M16 9 21 6q2-1 2 1v10q0 2-2 1l-5-3z" />
            </svg>
          </button>
          {pop(
            'camera',
            '게임 화면 녹화',
            <>
              <div className="fly-heading">게임 화면 녹화</div>
              {video.phase === 'idle' ? (
                <MenuAction
                  icon="screen"
                  title="녹화할 창 선택"
                  disabled={!state?.processRunning}
                  on={go(() => void video.start())}
                />
              ) : (
                <MenuAction
                  icon="download"
                  title={
                    video.phase === 'recording'
                      ? '녹화 중지 및 저장'
                      : video.phase === 'saving'
                        ? '저장 중…'
                        : '창 선택 중…'
                  }
                  disabled={video.phase !== 'recording'}
                  on={go(video.stop)}
                />
              )}
            </>
          )}
        </div>
      )}
      <div className="action-anchor mode-save-anchor">
        <div className="mode-save-control" role="group" aria-label="모드 관리">
          <button
            type="button"
            className="save-pill"
            role="switch"
            aria-label="모드 저장"
            aria-checked={supported && modeAuto}
            data-enabled={supported && modeAuto}
            data-tooltip={supported ? (modeAuto ? '모드 저장 끄기' : '모드 저장 켜기') : undefined}
            disabled={!supported || working}
            onClick={go(() => setModeAuto(!modeAuto))}
          >
            <span className="mode-thumb" aria-hidden="true">
              <i><Icon name="bolt" size={11} /></i>
            </span>
            모드 저장
          </button>
          <button
            type="button"
            className="save-dropdown"
            disabled={!selected}
            {...trigger('save', '모드 저장 메뉴')}
            onKeyDown={(event) => {
              if (event.key === 'ArrowDown') {
                event.preventDefault();
                set('save');
              }
            }}
          >
            <Icon name="chevron" size={16} />
          </button>
        </div>
        {pop(
          'save',
          '모드 저장',
          <>
            {supported && (
              <>
                <MenuAction
                  icon="upload"
                  title="내보내기"
                  disabled={!canExport || working}
                  on={go(() => openModes('export'))}
                />
                <MenuAction icon="download" title="불러오기" disabled={working} on={go(() => openModes('load'))} />
              </>
            )}
            <MenuAction
              icon="folder"
              title="저장 폴더 열기"
              disabled={!selected}
              on={go(() => void window.hexshift.modePresets.folder(game).catch(ctx.report))}
            />
          </>
        )}
      </div>
    </div>
  );
}
