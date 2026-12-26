import { useEffect, useRef, useState } from 'react';
import { definition, executableName, isTrainer } from '../catalog';
import type { Store } from '../../shared/types';
import { Icon } from '../Icon';
import { SteamMark } from '../library/Library';
import type { Context } from '../controlModel';
import { endPlayLabel, playLabel, playReady } from './labels';

export function PlayControl({ ctx }: { ctx: Context }) {
  const { game, state, source, working, progress } = ctx;
  const [open, setOpen] = useState(false);
  const [drag, setDrag] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const dropdown = useRef<HTMLButtonElement>(null);
  const local = ctx.options.customFiles[game];
  const canLaunch = source === 'local' ? !!local : !!ctx.info?.installed;
  const running = !!state?.processRunning;
  const locked = working || !!progress || running || !state;
  const plainOnly = ctx.incompatible || !isTrainer(game);
  const active = !!(progress || state?.scanning || state?.connected);
  const ready = !progress && playReady(state);
  const label =
    running && plainOnly && !active
      ? '실행 중'
      : ctx.incompatible && !active && canLaunch
        ? '게임만 실행'
        : playLabel(state, progress);
  const text = plainOnly && canLaunch
    ? '모드 없이 실행'
    : running
      ? '실행 중인 게임에 연결'
      : canLaunch
        ? (source === 'steam' ? 'Steam' : '등록된 실행 파일') + '에서 실행 후 자동 연결'
        : '게임 출처 선택';
  const endLabel = endPlayLabel(state, progress);
  useEffect(() => {
    if (!open) return;
    if (active) {
      setOpen(false);
      return;
    }
    const dismiss = (event: Event) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false);
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setOpen(false);
        dropdown.current?.focus();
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
  }, [open, active]);
  function start() {
    setOpen(false);
    ctx.play(true, () => setOpen(true));
  }
  function store(id: Store) {
    setOpen(false);
    if (id === 'steam' && ctx.info?.installed) {
      ctx.selectSource('steam');
      return;
    }
    void window.hexshift.openStore(game, id).catch(ctx.report);
  }
  function register(file?: File) {
    setOpen(false);
    ctx.pick(file);
  }
  const stores: Store[] = ['steam', ...(Object.keys(definition(game).stores || {}) as Store[])];
  return (
    <div className="play-control toolbar" ref={ref}>
      <div className="connect-pill" data-play-state={ready ? 'playing' : active ? 'loading' : 'idle'}>
        {active ? (
          <>
            <span className="connect-button play-stage" role="status" aria-atomic="true">
              {!ready && <span aria-hidden="true" className="spinner small" />}
              {label}
            </span>
            <button
              className="connect-dropdown play-disconnect"
              aria-label={endLabel}
              data-tip={endLabel}
              disabled={progress?.phase === 'canceling' || (!progress && working && !state?.scanning)}
              onClick={ctx.endPlay}
            >
              <Icon name="close" size={16} />
            </button>
          </>
        ) : (
          <>
            <button
              className="connect-button"
              aria-label={label}
              onClick={start}
              data-tip={text}
              disabled={!state || working || (running && plainOnly)}
            >
              <Icon name="play" size={17} />
              {label}
            </button>
            <button
              ref={dropdown}
              className="connect-dropdown"
              aria-label="게임 연결 메뉴"
              data-trigger="connect"
              aria-haspopup="menu"
              aria-expanded={open}
              onClick={() => setOpen((v) => !v)}
            >
              <Icon name="chevron" size={16} />
            </button>
          </>
        )}
      </div>
      {open && !active && (
        <div className="menu-surface game-pop pop-connect" role="menu" aria-label="게임 출처 선택">
          <button
            className="menu-action plain-launch"
            role="menuitem"
            disabled={locked || !canLaunch}
            onClick={() => {
              setOpen(false);
              ctx.play(false);
            }}
          >
            <Icon name="play" size={17} />
            모드 없이 실행
          </button>
          {running && !plainOnly && (
            <button
              className="menu-action"
              role="menuitem"
              disabled={working}
              onClick={() => {
                setOpen(false);
                ctx.connect();
              }}
            >
              <Icon name="link" size={17} />
              실행 중인 게임에 직접 연결
            </button>
          )}
          <div className="fly-divider" />
          <div className="source-caption">
            <Icon name="gamepad" size={18} />
            게임 출처 선택
          </div>
          {stores.map((id) => {
            const installed = id === 'steam' && !!ctx.info?.installed;
            const chosen = installed && source === 'steam';
            return (
              <button
                key={id}
                className="menu-action store-choice"
                role={installed ? 'menuitemradio' : 'menuitem'}
                aria-checked={installed ? chosen : undefined}
                disabled={installed && locked}
                data-store={id}
                title={installed ? 'Steam에서 실행하도록 선택' : '공식 상점 열기'}
                onClick={() => store(id)}
              >
                <i>{chosen && <Icon name="check" size={17} />}</i>
                <b className={'store-mark ' + id}>
                  {id === 'steam' ? <SteamMark /> : id === 'epic' ? 'E' : 'G'}
                </b>
                <span>{{ steam: 'Steam', epic: 'Epic', gog: 'GOG' }[id]}</span>
                {installed ? (
                  <small>설치됨</small>
                ) : (
                  <i className="outbound">
                    <Icon name="external" size={13} />
                  </i>
                )}
              </button>
            );
          })}
          {local && (
            <button
              role="menuitemradio"
              aria-checked={source === 'local'}
              className="menu-action store-choice"
              disabled={locked}
              title={local}
              onClick={() => {
                ctx.selectSource('local');
                setOpen(false);
              }}
            >
              <i>{source === 'local' && <Icon name="check" size={17} />}</i>
              <Icon name="folder" />
              <span>
                직접 등록<small>{local}</small>
              </span>
            </button>
          )}
          <div className="fly-divider" />
          {isTrainer(game) && (
            <button
              className={'drop-path game-file' + (drag ? ' hovering' : '')}
              disabled={locked}
              onDragOver={(event) => {
                event.preventDefault();
                if (!locked) setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDrag(false);
                if (!locked && event.dataTransfer.files.length === 1) register(event.dataTransfer.files[0]);
              }}
              onClick={() => register()}
            >
              <span>
                <Icon name="plus" size={16} />
                게임 .exe 추가
              </span>
              <small>또는 여기에 파일 끌어 놓기</small>
            </button>
          )}
          {running && isTrainer(game) ? (
            <p className="fly-note">게임을 종료한 뒤 변경하세요.</p>
          ) : !canLaunch && isTrainer(game) ? (
            <p className="fly-note">{executableName(game)} 파일을 선택하세요.</p>
          ) : null}
        </div>
      )}
    </div>
  );
}
