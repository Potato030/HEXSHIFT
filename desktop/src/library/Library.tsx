import { useEffect, useRef, useState } from 'react';
import { Icon } from '../Icon';
import { filterLibrary, type LibraryGame } from '../libraryModel';
import type { DesktopOptions } from '../../shared/types';

export function GameArt({ item, kind }: { item: LibraryGame; kind: 'icon' | 'header' | 'cover' }) {
  const [failed, set] = useState('');
  const file = item[kind] || item.header || item.cover || item.hero;
  return file && file !== failed ? (
    <img alt="" src={file} onError={() => set(file)} />
  ) : (
    <span aria-hidden="true" className="game-initials">
      {item.initials}
    </span>
  );
}
export function Star({ on, toggle, title }: { on: boolean; toggle: () => void; title: string }) {
  const label = on ? '즐겨찾기 해제' : '즐겨찾기 추가';
  return (
    <button
      className="favorite-btn"
      aria-pressed={on}
      aria-label={title + ' ' + label}
      title={label}
      onClick={toggle}
    >
      <Icon name="star" size={18} />
    </button>
  );
}
export function SteamMark() {
  return (
    <svg
      aria-hidden="true"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.2"
    >
      <circle cx="16" cy="8" r="5.4" />
      <circle cx="16" cy="8" r="2.5" />
      <circle cx="8" cy="17" r="3.9" />
      <path d="M1 13l7 3.7m1-3.5 2.6-6m.2 10L17 13" />
    </svg>
  );
}
type LibraryProps = {
  items: LibraryGame[];
  options: DesktopOptions;
  change: (delta: Partial<DesktopOptions>) => void;
  query: string;
  setQuery: (query: string) => void;
  open: (item: LibraryGame) => void;
  star: (id: string) => void;
  working: boolean;
};
export function Library({ items, options: o, query, setQuery, change, open, star, working }: LibraryProps) {
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [from, setFrom] = useState<'all' | 'plain'>('all');
  const shown = filterLibrary(items, o.librarySort, onlyFavorites, query).filter(
    (item) => from === 'all' || !item.supported || item.incompatible
  );
  const blocks = [
    {
      name: from === 'plain' ? '모드 없이 실행' : '플레이 준비 완료',
      list: shown.filter((row) => row.installed),
    },
    { name: '설치되지 않은 게임', list: shown.filter((row) => !row.installed) },
  ];
  return (
    <article className="collection">
      <header className="collection-top">
        <h1>내 게임</h1>
        <div className="library-group layout-group" role="group" aria-label="라이브러리 보기">
          <button
            aria-label="격자 보기"
            title="격자 보기"
            aria-pressed={o.libraryLayout === 'grid'}
            onClick={() => change({ libraryLayout: 'grid' })}
          >
            <Icon name="grid" size={16} />
          </button>
          <button
            aria-label="목록 보기"
            title="목록 보기"
            aria-pressed={o.libraryLayout === 'list'}
            onClick={() => change({ libraryLayout: 'list' })}
          >
            <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
              <rect x="1" y="2" width="14" height="5" rx="1.3" />
              <rect x="1" y="9" width="14" height="5" rx="1.3" />
            </svg>
          </button>
        </div>
      </header>
      <form
        role="search"
        className="library-search"
        onSubmit={(e) => {
          e.preventDefault();
          document.querySelector<HTMLButtonElement>('.collection .open-game')?.focus();
        }}
      >
        <label>
          <Icon name="search" size={19} />
          <input
            aria-label="라이브러리 검색"
            type="search"
            placeholder="검색"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <button type="submit" disabled={!query.trim() || !shown.length}>
          검색
        </button>
      </form>
      <div className="library-filters">
        <div className="library-group" role="group" aria-label="게임 필터">
          <button
            aria-pressed={!onlyFavorites && from === 'all'}
            onClick={() => {
              setOnlyFavorites(false);
              setFrom('all');
            }}
          >
            <Icon name="grid" size={16} />
            전체
          </button>
          <button
            aria-pressed={onlyFavorites}
            onClick={() => {
              setOnlyFavorites(!onlyFavorites);
              setFrom('all');
            }}
          >
            <Icon name="star" size={16} />
            즐겨찾기
          </button>
        </div>
        <span className="library-sort-label">정렬 기준</span>
        <div className="library-group" role="group" aria-label="정렬 기준">
          <button aria-pressed={o.librarySort === 'recent'} onClick={() => change({ librarySort: 'recent' })}>
            최근 플레이한 게임
          </button>
          <button aria-pressed={o.librarySort === 'title'} onClick={() => change({ librarySort: 'title' })}>
            A~Z
          </button>
        </div>
        <button
          className="only-plain"
          aria-pressed={from === 'plain'}
          onClick={() => {
            setOnlyFavorites(false);
            setFrom(from === 'plain' ? 'all' : 'plain');
          }}
        >
          <Icon name="play" size={14} />
          모드 없이 실행
        </button>
      </div>
      {!shown.length && (
        <div className="library-empty">
          <Icon name={onlyFavorites ? 'star' : 'search'} size={27} />
          <h2>
            {query
              ? '검색 결과가 없습니다.'
              : onlyFavorites
                ? '즐겨찾기가 비어 있습니다.'
                : '표시할 게임이 없습니다.'}
          </h2>
          <p>
            {onlyFavorites ? '게임 제목 옆의 별표를 눌러 추가하세요.' : '다른 검색어 또는 필터를 사용하세요.'}
          </p>
          <button
            className="fine-button"
            onClick={() => {
              setOnlyFavorites(false);
              setFrom('all');
              setQuery('');
            }}
          >
            전체 게임 보기
          </button>
        </div>
      )}
      {blocks.map(
        ({ name, list }) =>
          list.length > 0 && (
            <section className="collection-section" key={name}>
              <h2>
                {name} <small>{list.length}</small>
              </h2>
              <div className={'collection-' + o.libraryLayout}>
                {list.map((item) => (
                  <div className="collection-item" data-game={item.id} key={item.id}>
                    <button
                      className="open-game"
                      disabled={working}
                      onClick={() => open(item)}
                      title={item.title}
                    >
                      <span className="library-image">
                        <GameArt item={item} kind={o.libraryLayout === 'grid' ? 'cover' : 'header'} />
                      </span>
                      <strong>{item.title}</strong>
                      <span className="library-genres">
                        {item.genres ||
                          (item.minutes == null
                            ? ''
                            : (item.minutes / 60).toLocaleString('ko', { maximumFractionDigits: 1 }) +
                              '시간 플레이')}
                      </span>
                      <span className="library-platform" title={item.source}>
                        {item.source === 'Steam' ? (
                          <SteamMark />
                        ) : (
                          <Icon
                            name={
                              item.source === 'Microsoft Store'
                                ? 'grid'
                                : item.id === 'bsg_eft'
                                  ? 'gamepad'
                                  : 'folder'
                            }
                            size={16}
                          />
                        )}
                        <span>{item.source}</span>
                        {item.profile?.resourceIds ? (
                          <small>지원 {item.profile.resourceIds.length}개</small>
                        ) : (
                          (!item.supported || item.incompatible) && (
                            <small>{item.incompatible ? '버전 미지원' : '미구현'}</small>
                          )
                        )}
                      </span>
                      <span className="library-link">
                        {item.profile?.resourceIds
                          ? '지원 ' + item.profile.resourceIds.length + '개'
                          : item.incompatible
                            ? '버전 미지원'
                            : item.supported
                              ? '게임 보기'
                              : '치트 미구현'}
                        <Icon name="arrow" size={14} />
                      </span>
                    </button>
                    <Star on={item.favorite} toggle={() => star(item.id)} title={item.title} />
                  </div>
                ))}
              </div>
            </section>
          )
      )}
    </article>
  );
}

export function PlainGame({
  item,
  star,
  launch,
  settings,
  busy,
  hidden,
}: {
  item: LibraryGame;
  star: () => void;
  launch: () => void;
  settings: () => void;
  busy: boolean;
  hidden: boolean;
}) {
  const [show, set] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!show) return;
    const hide = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) set(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') set(false);
    };
    document.addEventListener('pointerdown', hide);
    document.addEventListener('focusin', hide);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('pointerdown', hide);
      document.removeEventListener('focusin', hide);
      document.removeEventListener('keydown', escape);
    };
  }, [show]);
  const play = () => {
    set(false);
    launch();
  };
  const launcher = item.id === 'bsg_eft';
  const action = launcher ? '런처 열기' : item.installed ? '모드 없이 실행' : 'Steam 상점 열기';
  return (
    <>
      {!hidden && !item.hero && !item.header && (
        <div className="initials-backdrop" aria-hidden="true">
          {item.initials}
        </div>
      )}
      <header className="game-header plain-header">
        <div className="game-cover">
          <GameArt item={item} kind="cover" />
        </div>
        <div className="game-heading">
          <h1 title={item.title}>{item.title}</h1>
          <div className="play-control toolbar" ref={ref}>
            <div className="connect-pill">
              <button className="connect-button" title={action} disabled={busy} onClick={play}>
                <Icon name={item.installed ? 'play' : 'external'} size={17} />
                {busy ? '실행 중' : launcher ? action : item.installed ? '플레이' : '상점 열기'}
              </button>
              <button
                className="connect-dropdown"
                aria-label="게임 출처"
                aria-expanded={show}
                onClick={() => set(!show)}
              >
                <Icon name="chevron" size={16} />
              </button>
            </div>
            {show && (
              <div className="menu-surface game-pop pop-connect">
                <button className="menu-action" onClick={play} disabled={!item.installed || busy}>
                  <Icon name="play" />
                  {action}
                </button>
                <div className="fly-divider" />
                <div className="source-caption">
                  <Icon name="gamepad" />
                  게임 출처
                </div>
                <div className="menu-action store-choice">
                  <Icon name={item.installed ? 'check' : 'info'} />
                  {item.source === 'Steam' ? <SteamMark /> : <Icon name="grid" />}
                  <span>{item.source}</span>
                  <small>{item.installed ? '설치됨' : '미설치'}</small>
                </div>
              </div>
            )}
          </div>
        </div>
        <div className="game-actions toolbar">
          <div className="favorite-alert">
            <Star on={item.favorite} title={item.title} toggle={star} />
          </div>
          <button className="action-circle" aria-label="게임 설정" title="게임 설정" onClick={settings}>
            <Icon name="more" />
          </button>
        </div>
        <dl className="game-facts" aria-label="게임 정보">
          <div>
            <dt>게임 출처</dt>
            <dd title={item.source}>
              {item.source === 'Steam' && <SteamMark />}
              {item.source}
            </dd>
          </div>
          <div>
            <dt>플레이 시간</dt>
            <dd>
              {item.minutes == null
                ? '-'
                : item.minutes < 60
                  ? item.minutes + '분'
                  : (item.minutes / 60).toLocaleString('ko', { maximumFractionDigits: 1 }) + '시간'}
            </dd>
          </div>
          <div>
            <dt>마지막 플레이</dt>
            <dd>{item.recent ? new Date(item.recent * 1000).toLocaleDateString('ko-KR') : '-'}</dd>
          </div>
          <div>
            <dt>장르</dt>
            <dd title={item.genres}>{item.genres || '-'}</dd>
          </div>
        </dl>
      </header>
      <div className="list-toolbar">
        <div className="view-tabs">
          <button className="active">
            전체 기능 <span>0</span>
          </button>
        </div>
      </div>
      <div className="unimplemented" data-testid="unimplemented">
        <div className="plain-mark">
          <Icon name="bolt" size={28} />
        </div>
        <h2>치트 미구현</h2>
        <p>
          {launcher
            ? 'Battlestate Games 런처에서 게임을 시작하세요.'
            : item.installed
              ? '이 게임은 모드 없이 플레이할 수 있습니다.'
              : '현재 이 PC에 설치되어 있지 않습니다.'}
        </p>
        <button className="fine-button" disabled={busy} onClick={play}>
          {action}
        </button>
      </div>
    </>
  );
}
