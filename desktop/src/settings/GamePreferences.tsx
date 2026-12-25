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
        detail="숨겨도 지정한 키는 계속 작동합니다."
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
        detail="라이브러리에서는 계속 선택할 수 있습니다."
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
      detail={state?.settings.hotkeys ? '선택한 게임에만 적용합니다.' : '전체 단축키가 꺼져 있습니다.'}
      disabled={!state || working || !isTrainer(game)}
      value={!!state?.settings.gameHotkeys && isTrainer(game)}
      on={(enabled) => void run('setGameHotkeys', { game, enabled })}
    />
  );
}

export function SourcePanel({ ctx }: { ctx: Context }) {
  const { state, game, working, pick, info } = ctx;
  const [drag, setDrag] = useState(false);
  const disabled = !state || working || !!state.connected || !!state.processRunning || !!ctx.progress;
  if (!isTrainer(game))
    return (
      <div className="source-panel">
        <div className="source-title">
          <Icon name="screen" />
          <strong>{info?.installed ? 'Steam · 설치됨' : 'Steam · 미설치'}</strong>
        </div>
        <p>치트 미구현 · Steam에서 게임만 실행할 수 있습니다.</p>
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
      <p className="local-path">
        {ctx.source === 'local'
          ? ctx.options.customFiles[game]
          : info?.installed && ctx.options.customFiles[game]
            ? 'Steam 라이브러리에서 실행합니다.'
            : pathFor(state) || '등록된 실행 파일이 없습니다.'}
      </p>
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
        실행 파일 선택
      </button>
      <p>
        {state?.processRunning
          ? '경로를 변경하려면 먼저 게임을 종료하세요.'
          : executableName(game) + ' 파일을 여기에 끌어 놓아도 됩니다.'}
      </p>
    </div>
  );
}
