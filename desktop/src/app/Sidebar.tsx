import { Icon, type IconName } from '../Icon';
import { isTrainer } from '../catalog';
import { GameArt } from '../library/Library';
import type { LibraryGame } from '../libraryModel';
import type { Workspace } from './useWorkspace';
function Nav({
  active,
  icon,
  label,
  onClick,
}: {
  active: boolean;
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button className={`nav-link ${active ? 'active' : ''}`} onClick={onClick}>
      <Icon name={icon} />
      <span>{label}</span>
    </button>
  );
}
type Props = Pick<
  Workspace,
  | 'options'
  | 'change'
  | 'currentGame'
  | 'view'
  | 'working'
  | 'progress'
  | 'opening'
  | 'plainBusy'
  | 'openGame'
  | 'report'
  | 'game'
  | 'snapshot'
  | 'setSection'
  | 'plain'
  | 'source'
  | 'canLaunch'
  | 'navigate'
  | 'launchPlain'
  | 'play'
  | 'settingsOpen'
  | 'gameTool'
  | 'sidebarLibrary'
  | 'favorites'
  | 'others'
  | 'update'
  | 'asset'
>;
export function Sidebar({
  options,
  change,
  currentGame,
  view,
  working,
  progress,
  opening,
  plainBusy,
  openGame,
  report,
  game,
  snapshot,
  setSection,
  plain,
  source,
  canLaunch,
  navigate,
  launchPlain,
  play,
  settingsOpen,
  gameTool,
  sidebarLibrary,
  favorites,
  others,
  update,
  asset,
}: Props) {
  const sidebar = (items: LibraryGame[], favorite: boolean) => (
    <section className={favorite ? 'sidebar-favorites' : 'sidebar-others'}>
      <div className="library-label">
        <Icon name={favorite ? 'star' : 'grid'} size={16} />
        {favorite ? '즐겨찾기' : '내 게임'}
        <span>{items.length}</span>
        {!favorite && options && (
          <button
            title={options.librarySort === 'recent' ? '이름 순으로 정렬' : '최근 플레이 순으로 정렬'}
            aria-label="내 게임 정렬"
            onClick={() => change({ librarySort: options.librarySort === 'recent' ? 'title' : 'recent' })}
          >
            ⇅
          </button>
        )}
      </div>
      <nav className="game-list" aria-label={favorite ? '즐겨찾기' : '내 게임'}>
        {items.map((item) => (
          <button
            key={item.id}
            className={'game-link ' + (item.id === currentGame.id && view !== 'library' ? 'selected' : '')}
            data-game={item.id}
            title={item.title}
            disabled={(working && !progress) || progress?.phase === 'canceling' || opening || plainBusy}
            onClick={() => void openGame(item).catch(report)}
          >
            <GameArt item={item} kind="icon" />
            <span>{item.title}</span>
            {item.game === game && snapshot?.connected && <i className="status-dot connected" />}
          </button>
        ))}
      </nav>
    </section>
  );
  return (
    <aside className="sidebar">
      <div className="selected-game">
        <GameArt item={currentGame} kind="icon" />
        <span title={currentGame.title}>{currentGame.title}</span>
        <button className="mini-options" aria-label="선택한 게임 설정" onClick={() => setSection('game')}>
          <Icon name="more" size={15} />
        </button>
        <button
          className="mini-connect"
          aria-label={
            plain
              ? plain.id === 'bsg_eft'
                ? '런처 열기'
                : plain.installed
                  ? '모드 없이 실행'
                  : '상점 열기'
              : progress
                ? '실행 대기 취소'
                : snapshot?.connected
                  ? '연결 해제'
                  : snapshot?.processRunning
                    ? '실행 중인 게임에 연결'
                    : source === 'local'
                      ? '등록된 게임 실행'
                      : canLaunch
                        ? 'Steam에서 플레이'
                        : '게임 출처 확인'
          }
          disabled={
            plain
              ? plainBusy
              : !snapshot ||
                opening ||
                progress?.phase === 'canceling' ||
                (!progress && working && !snapshot.scanning) ||
                ((!isTrainer(game) || currentGame.incompatible) &&
                  snapshot.processRunning &&
                  !snapshot.connected &&
                  !progress)
          }
          onClick={() => {
            navigate('custom');
            if (plain) void launchPlain(plain);
            else play();
          }}
        >
          <Icon name={progress ? 'stop' : snapshot?.connected ? 'check' : 'play'} size={15} />
        </button>
      </div>
      <nav className="main-nav" aria-label="현재 게임 메뉴">
        <Nav
          active={view === 'custom' || view === 'supported'}
          icon="sliders"
          label="맞춤설정"
          onClick={() => navigate('custom')}
        />
        {!plain && (
          <>
            <Nav
              active={view === 'pinned'}
              icon="pin"
              label="고정한 기능"
              onClick={() => navigate('pinned')}
            />
            <Nav
              active={view === 'experimental'}
              icon="flask"
              label="테스트 기능"
              onClick={() => navigate('experimental')}
            />
          </>
        )}
      </nav>
      <nav className="utility-nav" aria-label="앱 메뉴">
        <Nav active={view === 'library'} icon="grid" label="라이브러리" onClick={() => navigate('library')} />
        <Nav active={settingsOpen} icon="settings" label="설정" onClick={() => setSection('general')} />
        {gameTool && <Nav active={false} icon="folder" {...gameTool} />}
      </nav>
      <div className="sidebar-library" ref={sidebarLibrary}>
        {favorites.length > 0 && sidebar(favorites, true)}
        {sidebar(others, false)}
      </div>
      <footer className="sidebar-footer">
        <img className="tiny-emblem" src={asset('icons/hexshift.png')} alt="" />
        <div>
          {update?.status === 'ready'
            ? '종료 시 업데이트'
            : update?.status === 'downloading'
              ? '업데이트 다운로드 중'
              : 'v' + (update?.current || '…')}
          <small>오프라인 싱글플레이 전용</small>
        </div>
      </footer>
    </aside>
  );
}
