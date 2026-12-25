import { useState } from 'react';
import { isTrainer, executableName, pathFor } from '../catalog';
import { SwitchRow } from '../ui/Preferences';
import { Icon } from '../Icon';
import type { Context } from '../controlModel';
export function GameDisplay({ ctx }: { ctx: Context }) {
  const { game, options: o, toggleList } = ctx;
  return (
    <>
      <SwitchRow
        title="단축키 표시"
        value={!o.hiddenKeys.includes(game)}
        on={() => toggleList('hiddenKeys')}
      />
      <SwitchRow
        title="게임 배경 표시"
        value={!o.hiddenArt.includes(game)}
        on={() => toggleList('hiddenArt')}
      />
      <SwitchRow
        title="사이드바에서 숨기기"
        value={o.hiddenGames.includes(game)}
        on={() => toggleList('hiddenGames')}
      />
    </>
  );
}

export function GameKeys({ ctx }: { ctx: Context }) {
  const { game, state, run, working } = ctx;
  return (
    <SwitchRow
      title="이 게임의 단축키"
      detail={state?.settings.hotkeys ? undefined : '전체 단축키가 꺼져 있습니다.'}
      disabled={!state || working || !isTrainer(game)}
      value={!!state?.settings.gameHotkeys && isTrainer(game)}
      on={(enabled) => void run('setGameHotkeys', { game, enabled })}
    />
  );
}

export function SourcePanel({ ctx }: { ctx: Context }) {
  const { state, game, working, pick, info } = ctx;
  const [drag, setDrag] = useState(false);
  const currentPath =
    ctx.source === 'local'
      ? ctx.options.customFiles[game]
      : !ctx.options.customFiles[game]
        ? pathFor(state)
        : undefined;
  const disabled = !state || working || !!state.connected || !!state.processRunning || !!ctx.progress;
  if (!isTrainer(game))
    return (
      <div className="source-panel">
        <div className="source-title">
          <Icon name="screen" />
          <strong>{info?.installed ? 'Steam · 설치됨' : 'Steam · 미설치'}</strong>
        </div>
        <p>치트 미구현</p>
      </div>
    );
  return (
    <div className="source-panel">
      <div className="source-title">
        <Icon name="screen" />
        <strong>
          {ctx.source === 'local' ? '직접 등록' : info?.installed ? 'Steam · 설치됨' : '게임 실행 파일'}
        </strong>
        {info?.installed && <Icon name="check" size={16} />}
      </div>
      {currentPath && <p className="local-path">{currentPath}</p>}
      <button
        className={'drop-path' + (drag ? ' hovering' : '')}
        disabled={disabled}
        onDragOver={(e) => {
          e.preventDefault();
          if (!disabled) setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          if (!disabled && e.dataTransfer.files.length === 1) pick(e.dataTransfer.files[0]);
        }}
        onClick={() => pick()}
      >
        <Icon name="folder" />
        {drag ? executableName(game) : '실행 파일 선택'}
      </button>
      {state?.processRunning && <p>게임을 종료한 뒤 변경하세요.</p>}
    </div>
  );
}
