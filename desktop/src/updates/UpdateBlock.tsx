import type { Context } from '../controlModel';
export function UpdateBlock({ ctx }: { ctx: Context }) {
  const update = ctx.update;
  const versionHint =
    update?.status === 'current'
      ? update.latest === update.current ? '최신' : '업데이트 없음'
      : update?.latest && update.latest !== update.current
        ? '최신 버전 ' + update.latest
        : null;
  return (
    <section className="update-info" aria-live="polite">
      <div>
        <strong>
          설치 버전 {update?.current || '…'}
          {versionHint && ' · ' + versionHint}
        </strong>
        {update?.description && !['checking', 'current'].includes(update.status) && (
          <p>{update.description}</p>
        )}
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
