import { useEffect, useState } from 'react';
import type { Context } from '../controlModel';
export function PositionPicker({ ctx }: { ctx: Context }) {
  return (
    <div className="choice-group" role="group" aria-label="알림 위치">
      {(['top', 'center', 'bottom'] as const).map((key, i) => (
        <button
          key={key}
          aria-pressed={ctx.options.position === key}
          onClick={() => ctx.change({ position: key })}
        >
          {['상단', '중앙', '하단'][i]}
        </button>
      ))}
    </div>
  );
}

export function Volume({ ctx }: { ctx: Context }) {
  const [draft, set] = useState(ctx.options.volume);
  useEffect(() => set(ctx.options.volume), [ctx.options.volume]);
  return (
    <div className="volume-control">
      <input
        type="range"
        aria-label="효과음 볼륨"
        min={0}
        max={100}
        value={draft}
        disabled={!ctx.state?.settings.sound}
        onChange={(e) => set(e.target.valueAsNumber)}
        onPointerUp={(e) => ctx.change({ volume: e.currentTarget.valueAsNumber })}
        onKeyUp={(e) => ctx.change({ volume: e.currentTarget.valueAsNumber })}
        onBlur={() => {
          if (draft !== ctx.options.volume) ctx.change({ volume: draft });
        }}
      />
      <output>{draft}%</output>
    </div>
  );
}
