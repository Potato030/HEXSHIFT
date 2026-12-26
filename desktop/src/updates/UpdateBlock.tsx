import type { Context } from '../controlModel';
export function UpdateBlock({ ctx }: { ctx: Context }) {
  const update = ctx.update;
  return (
    <section className="update-info" aria-live="polite">
      <div>
        <strong>
          설치 버전 {update?.current || '…'}
          {update?.latest && '  ·  최신 버전 ' + update.latest}
        </strong>
        <p>{update?.description || '버전 정보를 확인하고 있습니다.'}</p>
      </div>
      <button
        className="fine-button"
        disabled={
          !update || ['disabled', 'checking', 'downloading', 'verifying', 'installing', 'available'].includes(update.status)
        }
        onClick={ctx.check}
      >
        {update?.status === 'checking' ? '확인 중…' : '업데이트 확인'}
      </button>
    </section>
  );
}
