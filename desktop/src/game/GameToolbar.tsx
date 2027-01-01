import { Star } from '../library/Library';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../Icon';
import { definition, isTrainer, titleFor } from '../catalog';
import { MenuAction, SwitchRow } from '../ui/Preferences';
import { QuickSettings } from '../settings/QuickSettings';
import type { Context, Menu } from '../controlModel';
import { exportValues, persistent } from '../modes/saved';
import type { ModePage } from '../modes/useSavedModes';
import type { Recording } from '../recording/useRecording';
export function GameToolbar({
  ctx,
  openModes,
  video,
}: {
  ctx: Context;
  openModes: (page: ModePage) => void;
  video: Recording | null;
}) {
  const { game, state, working, run } = ctx;
  const [menu, set] = useState<Menu | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const [remove, setRemove] = useState(false);
  const modes = state?.settings.savedModes;
  const count = Object.keys(modes ?? {}).length;
  const eligible = state?.features.filter((f) => f.game === game && persistent(f)) ?? [];
  const supported = eligible.some((f) => f.status !== 'experimental-validation-hold');
  const canExport = !!state && (Object.keys(exportValues(state, 'saved')).length > 0 ||
    Object.keys(exportValues(state, 'active')).length > 0);
  function close() {
    set(null);
    setRemove(false);
  }
  function toggle(which: Menu) {
    set(which === menu ? null : which);
    setRemove(false);
  }
  useEffect(() => {
    if (!menu) return;
    const dismiss = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        ref.current?.querySelector<HTMLButtonElement>('[data-trigger][aria-expanded=true]')?.focus();
        close();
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
      <div className="action-anchor">
        <button
          className="save-pill"
          {...trigger('save', '모드 저장')}
          data-enabled={supported && modes != null}
        >
          <span className="mode-thumb">
            <i>
              <Icon name="bolt" size={12} />
            </i>
          </span>
          모드 저장
          <small>
            {!supported && state?.buildProfile?.resourceIds ? '대기' : supported && modes != null ? 'ON' : '로컬'}
          </small>
        </button>
        {pop(
          'save',
          '모드 저장',
          <>
            {!supported ? (
              <p className="fly-note">
                {!isTrainer(game)
                  ? '치트 미구현'
                  : state?.buildProfile?.resourceIds
                    ? definition(game).assistedLaunch
                      ? '연결 대기 · 이전에 저장한 값 유지'
                      : '재검증 대기 · 이전에 저장한 값 유지'
                    : '일회성 기능만 지원'}
              </p>
            ) : remove ? (
              <div className="reset-confirm">
                <strong>모드 저장을 끌까요?</strong>
                <p>기억한 설정만 삭제됩니다. 내보낸 파일과 현재 효과는 유지됩니다.</p>
                <div>
                  <button className="fine-button" onClick={() => setRemove(false)}>
                    취소
                  </button>
                  <button
                    className="fine-button danger"
                    disabled={working}
                    onClick={async () => {
                      if (await run('setModeSave', { game, enabled: false })) setRemove(false);
                    }}
                  >
                    끄기
                  </button>
                </div>
              </div>
            ) : (
              <>
                <SwitchRow
                  title={modes == null ? '지속 기능 기억' : '지속 기능 기억 · ' + count + '개'}
                  value={modes != null}
                  disabled={working}
                  on={(enabled) => {
                    if (!enabled && count > 0) {
                      setRemove(true);
                      return;
                    }
                    void run('setModeSave', { game, enabled });
                  }}
                />
              </>
            )}
            {!!eligible.length && !remove && (
              <>
                <div className="fly-divider" />
                <MenuAction icon="download" title="불러오기" disabled={working} on={go(() => openModes('load'))} />
                <MenuAction icon="upload" title="내보내기" disabled={!canExport || working}
                  on={go(() => openModes('export'))} />
                <MenuAction icon="folder" title="저장 폴더 열기"
                  on={go(() => void window.hexshift.modePresets.folder().catch(ctx.report))} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
