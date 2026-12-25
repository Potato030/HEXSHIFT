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
  return (
    <>
      <SettingLine
        label="이번 실행의 연결 기록"
        detail="최근 20건을 표시합니다. 앱을 종료하면 기록이 사라집니다."
      >
        <button
          className="fine-button"
          disabled={!ctx.sessions.some((v) => v.end)}
          onClick={ctx.clearSessions}
        >
          완료 기록 지우기
        </button>
      </SettingLine>
      {!ctx.sessions.length && <p className="empty-pref">아직 연결한 게임이 없습니다.</p>}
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
