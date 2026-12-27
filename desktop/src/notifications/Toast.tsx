import { Icon } from '../Icon';
import type { Notice } from '../../shared/types';
export function Toast({ notice, dismiss }: { notice: Notice; dismiss: () => void }) {
  return (
    <div className={`notice ${notice.error ? 'notice-error' : ''}`} role={notice.error ? 'alert' : 'status'}>
      <div className="notice-icon">
        <Icon name={notice.error ? 'info' : 'check'} />
      </div>
      <div>
        <strong>{notice.heading}</strong>
        {notice.message && notice.message !== notice.heading && <p>{notice.message}</p>}
      </div>
      <button className="icon-button" aria-label="알림 닫기" data-tooltip="닫기" onClick={dismiss}>
        <Icon name="close" size={15} />
      </button>
    </div>
  );
}
