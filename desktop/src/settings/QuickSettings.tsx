import { useState, useRef, useEffect } from 'react';
import { Icon, type IconName } from '../Icon';
import { type Context, type Group } from '../controlModel';
import { isTrainer, titleFor } from '../catalog';
import { MenuAction, SwitchRow } from '../ui/Preferences';
import { GameDisplay, GameKeys, SourcePanel } from './GamePreferences';
import { PositionPicker } from '../notifications/Preferences';
function ResetItems({ ctx }: { ctx: Context }) {
  const { state, game, working, run } = ctx;
  const [confirm, set] = useState<'hotkeys' | 'values' | 'pins' | null>(null);
  const labels = { hotkeys: '단축키 초기화', values: '모드 값 초기화', pins: '고정 모두 해제' };
  if (confirm)
    return (
      <div className="reset-confirm">
        <strong>{labels[confirm]}</strong>
        <p>
          {titleFor(game)}의{' '}
          {confirm === 'pins'
            ? '고정을 모두 해제합니다.'
            : confirm === 'values'
              ? '입력값과 저장한 지속 효과를 초기화합니다. 게임 세이브는 바뀌지 않습니다.'
              : '단축키를 기본값으로 되돌립니다.'}
        </p>
        <div>
          <button className="fine-button" disabled={working} onClick={() => set(null)}>
            취소
          </button>
          <button
            className="fine-button danger"
            disabled={working || state?.connected}
            onClick={async () => {
              if (await run('resetGameSettings', { game, section: confirm })) set(null);
            }}
          >
            확인
          </button>
        </div>
      </div>
    );
  return (
    <>
      {(['hotkeys', 'values', 'pins'] as const).map((key) => (
        <MenuAction
          key={key}
          icon={key === 'pins' ? 'pin' : 'reset'}
          title={labels[key]}
          disabled={
            !state ||
            working ||
            state.connected ||
            (key === 'pins' ? !state.features.some((f) => f.game === game && f.pinned) : !isTrainer(game))
          }
          on={() => set(key)}
        />
      ))}
      {state?.connected && <p className="fly-note">초기화하려면 연결을 해제하세요.</p>}
    </>
  );
}

const groups: [Group, IconName, string][] = [
  ['source', 'screen', '게임 출처'],
  ['display', 'eye', '디스플레이 옵션'],
  ['mods', 'sliders', '모드 옵션'],
  ['alerts', 'bell', '알림 옵션'],
];

export function QuickSettings({ ctx }: { ctx: Context }) {
  const { game, state, options: o, toggleList } = ctx;
  const [sub, setSub] = useState<Group | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  function cancel() {
    if (timer.current) clearTimeout(timer.current);
  }
  useEffect(() => cancel, []);
  return (
    <div
      className="quick-wrap"
      onKeyDown={(e) => {
        if ((e.key === 'ArrowLeft' || e.key === 'Escape') && sub) {
          e.preventDefault();
          e.stopPropagation();
          cancel();
          setSub(null);
        }
      }}
    >
      {groups.map(([id, icon, label]) => (
        <button
          key={id}
          type="button"
          className="menu-action"
          role="menuitem"
          data-group={id}
          aria-expanded={sub === id}
          onMouseEnter={() => {
            cancel();
            timer.current = setTimeout(() => setSub(id), 155);
          }}
          onMouseLeave={cancel}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') {
              e.preventDefault();
              setSub(id);
            }
          }}
          onClick={() => {
            cancel();
            setSub(id);
          }}
        >
          <Icon name={icon} size={17} />
          <span>{label}</span>
          {id === 'source' && ctx.info?.installed && <small>STEAM</small>}
          <Icon name="arrow" size={14} />
        </button>
      ))}
      {[
        ctx.gameTool?.importSave && { icon: 'download' as const, label: '세이브 가져오기', onClick: ctx.gameTool.importSave },
        ctx.gameTool && { icon: 'folder' as const, ...ctx.gameTool },
      ].map((item) => item && (
        <button
          key={item.icon}
          type="button"
          role="menuitem"
          className="menu-action"
          data-game-tool={item.icon === 'folder' ? true : undefined}
          data-import-save={item.icon === 'download' ? true : undefined}
          onMouseEnter={() => {
            cancel();
            setSub(null);
          }}
          onFocus={() => {
            cancel();
            setSub(null);
          }}
          onClick={item.onClick}
        >
          <Icon name={item.icon} size={17} />
          <span>{item.label}</span>
        </button>
      ))}
      <div className="fly-divider" />
      <MenuAction icon="settings" title="전체 설정" on={() => ctx.open('general')} />
      {sub && (
        <div className="menu-surface sub-fly" key={sub} onMouseEnter={cancel}>
          <div className="fly-heading">{groups.find((g) => g[0] === sub)?.[2]}</div>
          {sub === 'source' && <SourcePanel ctx={ctx} />}
          {sub === 'display' && <GameDisplay ctx={ctx} />}
          {sub === 'mods' && (
            <>
              <GameKeys ctx={ctx} />
              <ResetItems ctx={ctx} />
            </>
          )}
          {sub === 'alerts' && (
            <>
              <SwitchRow
                title="이 게임의 알림"
                detail={state?.settings.toasts ? undefined : '전체 알림이 꺼져 있습니다.'}
                value={!o.mutedToasts.includes(game)}
                on={() => toggleList('mutedToasts')}
              />
              <div className="fly-heading">알림 위치</div>
              <PositionPicker ctx={ctx} />
              <MenuAction title="알림 설정" icon="bell" on={() => ctx.open('alerts')} />
            </>
          )}
        </div>
      )}
    </div>
  );
}
