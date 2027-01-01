import { Icon } from '../Icon';
import { connectionStatus } from '../play/labels';
import { RecordStatus } from '../recording/RecordStatus';
import type { Workspace } from './useWorkspace';
import './TitleBar.css';

type Props = Pick<
  Workspace,
  | 'asset'
  | 'back'
  | 'restoring'
  | 'searchRef'
  | 'search'
  | 'setSearch'
  | 'plain'
  | 'setView'
  | 'searchLabel'
  | 'video'
  | 'snapshot'
  | 'progress'
  | 'working'
  | 'run'
  | 'setSection'
  | 'events'
>;
export function TitleBar({
  asset,
  back,
  restoring,
  searchRef,
  search,
  setSearch,
  plain,
  setView,
  searchLabel,
  video,
  snapshot,
  progress,
  working,
  run,
  setSection,
  events,
}: Props) {
  const connection = connectionStatus(snapshot, progress);
  const retry = !plain && connection.retry;
  return (
    <header className="titlebar">
      <div className="wordmark">
        <img src={asset('icons/hexshift.png')} alt="" />
        HEX<span>SHIFT</span>
        {document.title === 'HEXSHIFT TEST' && <b className="build-tag">TEST</b>}
      </div>
      <button
        className="icon-button back-button"
        aria-label={back.label}
        data-tooltip={back.label}
        disabled={restoring}
        onClick={back.go}
      >
        <Icon name="back" />
      </button>
      <label className="global-search">
        <Icon name="search" size={16} />
        <input
          ref={searchRef}
          value={search}
          onChange={(event) => {
            setSearch(event.target.value);
            if (plain) setView('library');
          }}
          placeholder={searchLabel}
          aria-label={searchLabel}
          aria-keyshortcuts="Control+F"
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              setSearch('');
              event.currentTarget.blur();
            }
          }}
        />
        <kbd aria-hidden="true">Ctrl + F</kbd>
      </label>
      {video && (video.phase === 'recording' || video.phase === 'saving') && <RecordStatus video={video} />}
      <div className="titlebar-status" data-retry={retry ? true : undefined}>
        <span className={connection.ready ? 'status-dot connected' : 'status-dot'} />
        {retry ? (
          <button
            className="retry-link"
            aria-label={connection.label + ' · 추가 기능 다시 연결'}
            data-tooltip="추가 기능 다시 연결"
            disabled={working}
            onClick={() => void run('retryLink', retry)}
          >
            {connection.label}
            <Icon name="update" size={14} />
          </button>
        ) : connection.label || '개인 라이브러리'}
        <button
          className="icon-button"
          aria-label="알림 기록"
          data-tooltip="알림 기록"
          onClick={() => setSection('alerts')}
        >
          <Icon name="bell" size={16} />
          {events.length > 0 && <i />}
        </button>
        <button
          className="icon-button"
          aria-label="일반 설정"
          data-tooltip="설정"
          onClick={() => setSection('general')}
        >
          <Icon name="settings" size={18} />
        </button>
      </div>
    </header>
  );
}
