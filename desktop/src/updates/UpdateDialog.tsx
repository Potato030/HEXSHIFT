import { useEffect, useRef, useState } from 'react';
import type { UpdateState } from '../../shared/types';
import './UpdateDialog.css';

type Props = {
  update: UpdateState | null;
  logo: string | undefined;
  connected: boolean;
  check: () => void;
  respond: (id: string, accept: boolean) => void;
};

function Traces() {
  return (
    <svg className="update-traces" viewBox="0 0 280 190" aria-hidden="true">
      <defs>
        <linearGradient id="update-spectrum" x1="0" y1="0" x2="0.95" y2="0.65">
          <stop stopColor="#da35fd" />
          <stop offset=".5" stopColor="#9671fa" />
          <stop offset="1" stopColor="#14ecf7" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#update-spectrum)">
        {Array.from({length: 21}, (_, index) => (
          <path key={index} d="M0 -84 Q6 -84 12 -80 L66 -49 Q74 -44 74 -34 V34 Q74 44 66 49 L9 82 Q0 87 -9 82 L-66 49 Q-74 44 -74 34 V-34 Q-74 -44 -66 -49 L-12 -80 Q-6 -84 0 -84Z"
            opacity={index % 6 === 0 ? 0.84 : 0.38}
            transform={'translate(' + (182 + index * 3) + ' ' + (66 - index * 2) + ') rotate(' + (-17 + index * 3) + ') scale(' + (1.34 - index * .047) + ')'} />
        ))}
      </g>
    </svg>
  );
}

export function UpdateDialog({ update, logo, connected, check, respond }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [dismissed, dismiss] = useState<UpdateState | null>(null);
  const status = update?.status;
  const available = status === 'available';
  const downloading = status === 'downloading';
  const failed = !!update?.showError && update !== dismissed;
  const open = available || downloading || failed || status === 'verifying' || status === 'installing';
  useEffect(() => {
    const element = dialog.current;
    if (!open || !element) return;
    element.showModal();
    return () => element.close();
  }, [open]);

  if (!open || !update) return null;
  const later = () => {
    if (available && update.offerId) respond(update.offerId, false);
    else if (failed) dismiss(update);
  };
  const mb = (n = 0) => (n / 1048576).toFixed(1);
  return (
    <dialog ref={dialog} className="update-dialog" aria-labelledby="update-heading"
      aria-describedby="update-detail" onKeyDown={e => e.stopPropagation()}
      onCancel={event => { event.preventDefault(); later(); }}>
      <Traces />
      <div className="update-brand">
        <img src={logo} alt="" />HEX<span>SHIFT</span>
      </div>
      <div className="update-body">
        <h2 id="update-heading" aria-live="polite">
          {available ? '새 버전이 있습니다' : failed ? '업데이트하지 못했습니다' : update.description}
        </h2>
        <div className="update-versions">
          <span>v{update.current}</span>
          <svg width="22" height="18" viewBox="0 0 22 18" aria-hidden="true">
            <path d="M2 9h17m-6-6 6 6-6 6" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
          <strong>v{update.latest}</strong>
        </div>
        <p id="update-detail">
          {failed ? '현재 버전과 설정은 그대로 유지됩니다.' :
            connected ? '게임 연결을 해제하고 설치한 뒤 HEXSHIFT가 다시 열립니다.' :
            '설치가 끝나면 HEXSHIFT가 자동으로 다시 열립니다.'}
        </p>
        {available || failed ? (
          <div className="update-actions">
            <button className="update-quiet" onClick={later}>{failed ? '닫기' : '나중에'}</button>
            <button className="update-primary" onClick={() => {
              if (failed) check();
              else if (update.offerId) respond(update.offerId, true);
            }}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4"/>
              </svg>
              {failed ? '다시 시도' : '업데이트'}
            </button>
          </div>
        ) : (
          <div className="update-progress">
            <div role="progressbar" aria-label={update.description} aria-valuenow={downloading ? update.percent : undefined}>
              <div style={{width:(downloading ? update.percent : 100) + '%'}} />
            </div>
            <div className="update-stats">
              {downloading ? <>
                <strong>{update.percent}%</strong>
                <span>{mb(update.received)} / {mb(update.total)} MB</span>
                <button onClick={() => update.offerId && respond(update.offerId, false)}>취소</button>
              </> : <span>{status === 'verifying' ? '파일 무결성 검사 중' : 'HEXSHIFT를 다시 시작합니다'}</span>}
            </div>
          </div>
        )}
      </div>
    </dialog>
  );
}
