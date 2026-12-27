import { useEffect, useState } from 'react';
import type { Context } from '../controlModel';
import { clockText, titleFor } from '../controlModel';
import { SettingLine } from '../ui/Preferences';
export function Sessions({ ctx }: { ctx: Context }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  if (!ctx.sessions.length) return <p className="empty-pref">연결 기록 없음</p>;
  return (
    <>
      <SettingLine label="이번 실행">
        <button
          className="fine-button"
          disabled={!ctx.sessions.some((v) => v.end)}
          onClick={ctx.clearSessions}
        >
          종료된 기록 지우기
        </button>
      </SettingLine>
      {ctx.sessions.map((s) => (
        <SettingLine
          key={s.start}
          label={titleFor(s.game)}
          detail={new Date(s.start).toLocaleString('ko-KR')}
        >
          <b>
            {s.end ? '' : '연결 중 · '}
            {clockText((s.end ?? now) - s.start)}
          </b>
        </SettingLine>
      ))}
    </>
  );
}
