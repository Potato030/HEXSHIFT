import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { boundedValue, disconnectedSnapshot, formatValue, games, hotkeyFromEvent, steppedValue, visibleFeatures, type Feature, type GameId, type Notice, type Snapshot, type View } from './model';

type UpdateState = { current: string; latest: string | null; status: string; description: string };
type Bridge = {
  updateStatus(): Promise<UpdateState>;
  checkUpdates(): Promise<UpdateState>;
  request(method: string, params?: Record<string, unknown>): Promise<unknown>;
  subscribe(listener: (event: { event: string; data: unknown }) => void): () => void;
  pickGamePath(game: string): Promise<Snapshot | null>;
  installLeaders(): Promise<void>;
  openInternalFolder(): Promise<void>;
  windowAction(action: 'minimize' | 'maximize' | 'close'): void;
  getAssets(): Promise<string>;
};
const bridge = (window as unknown as { hexshift: Bridge }).hexshift;
type Run = (method: string, params?: Record<string, unknown>) => Promise<Snapshot | null>;
type IconName = 'search' | 'back' | 'sliders' | 'pin' | 'grid' | 'settings' | 'folder' | 'play' | 'chevron' | 'bolt' | 'info' | 'check' | 'close' | 'keyboard' | 'flask' | 'link' | 'sound';
function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  const paths: Record<IconName, ReactNode> = {
    search: <><circle cx="10" cy="10" r="6.5" /><path d="m15 15 5 5" /></>,
    back: <path d="m14 5-7 7 7 7M7 12h14" />,
    sliders: <><path d="M5 3v4m0 4v10M12 3v10m0 4v4M19 3v3m0 4v11" /><path d="M2 7h6M9 13h6M16 6h6" /></>,
    pin: <path d="m9 3 6 0-1 6 4 4v2h-5v6l-1 1-1-1v-6H6v-2l4-4z" />,
    grid: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><rect x="14" y="14" width="7" height="7" rx="1" /></>,
    settings: <><path d="m9 3 6 0 1 3 3 1 2 5-2 5-3 1-1 3H9l-1-3-3-1-2-5 2-5 3-1z" /><circle cx="12" cy="12" r="3" /></>,
    folder: <path d="M3 6h7l2 2h9v12H3zM3 6V4h7l2 2h9v2" />,
    play: <path d="m8 4 12 8-12 8z" />,
    chevron: <path d="m6 9 6 6 6-6" />,
    bolt: <path d="m13 2-8 12h6l-1 8 9-13h-7z" />,
    info: <><circle cx="12" cy="12" r="9" /><path d="M12 11v6M12 7v1" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    close: <path d="m6 6 12 12M6 18 18 6" />,
    keyboard: <><rect x="2" y="5" width="20" height="14" rx="3" /><path d="M5 9h1m3 0h1m3 0h1m3 0h2M5 12h1m3 0h1m3 0h1m3 0h2M7 16h10" /></>,
    flask: <><path d="M8 3h8m-6 0v7l-6 10h16l-6-10V3M7 15h10" /></>,
    link: <><path d="m9 15 6-6m-7 4-2 2a4 4 0 0 0 6 6l3-3m1-7 2-2a4 4 0 0 0-6-6L9 6" /></>,
    sound: <><path d="M3 9h4l5-5v16l-5-5H3zM16 8q5 4 0 8M19 5q8 7 0 14" /></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}
function isSnapshot(value: unknown): value is Snapshot { return !!value && typeof value === 'object' && Array.isArray((value as Snapshot).features); }

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [assets, setAssets] = useState('');
  const [view, setView] = useState<View>('custom');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [startupError, setStartupError] = useState('');
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [leadersOpen, setLeadersOpen] = useState(false);
  const [leadersInstalled, setLeadersInstalled] = useState(false);
  const [confirmEu4, setConfirmEu4] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [keyFeature, setKeyFeature] = useState<Feature | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot;
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const showNotice = useCallback((next: Notice) => {
    setNotice(next);
    if (noticeTimer.current) clearTimeout(noticeTimer.current);
    if (!next.error) noticeTimer.current = setTimeout(() => setNotice(null), 5000);
  }, []);
  const report = useCallback((error: unknown) => showNotice({ heading: '요청을 완료하지 못했어요', message: error instanceof Error ? error.message : String(error), error: true }), [showNotice]);
  const run = useCallback<Run>(async (method, params) => {
    const blocksActions = !['snapshot', 'setValue', 'setPinned', 'setPreferences', 'setHotkey'].includes(method);
    if (blocksActions) setPending(p => p + 1);
    try {
      const result = await bridge.request(method, params);
      if (isSnapshot(result)) { setSnapshot(result); return result; }
      if (method === 'diagnostics' && result && typeof result === 'object') showNotice({ heading: '진단 저장 완료', message: String((result as { path: string }).path), error: false });
      return snapshotRef.current;
    } catch (error) { report(error); return null; }
    finally { if (blocksActions) setPending(p => Math.max(0, p - 1)); }
  }, [report, showNotice]);

  useEffect(() => {
    if (!bridge) { setStartupError('데스크톱 연결을 사용할 수 없습니다. HEXSHIFT 실행 파일로 시작해 주세요.'); return; }
    let active = true;
    bridge.updateStatus().then(value => { if (active) setUpdate(value); }).catch(report);
    bridge.getAssets().then(value => { if (active) setAssets(value); }).catch(report);
    bridge.request('snapshot').then(value => { if (active && isSnapshot(value)) setSnapshot(value); }).catch(error => { if (active) setStartupError(String(error)); });
    const unsubscribe = bridge.subscribe(event => {
      if (event.event === 'update') { setUpdate(event.data as UpdateState); return; }
      if (!active) return;
      if (event.event === 'state' && isSnapshot(event.data)) { setSnapshot(event.data); setStartupError(''); }
      if (event.event === 'notice') showNotice(event.data as Notice);
      if (event.event === 'engineError' || event.event === 'engine-error') {
        const message = event.data && typeof event.data === 'object' && 'message' in event.data ? String(event.data.message) : String(event.data);
        setSnapshot(previous => previous ? disconnectedSnapshot(previous, message) : previous);
        setStartupError(message); setPending(0); report(new Error(message));
      }
    });
    return () => { active = false; unsubscribe(); if (noticeTimer.current) clearTimeout(noticeTimer.current); };
  }, [report, showNotice]);
  useEffect(() => {
    const dismiss = (event: PointerEvent) => { if (menuRef.current && !menuRef.current.contains(event.target as Node)) setMenuOpen(false); };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !keyFeature) { setMenuOpen(false); setSettingsOpen(false); setHelpOpen(false); setConfirmEu4(false); setLeadersOpen(false); }
      if (!keyFeature && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') { event.preventDefault(); searchRef.current?.focus(); }
    };
    document.addEventListener('pointerdown', dismiss); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', dismiss); document.removeEventListener('keydown', key); };
  }, [keyFeature]);

  const game = snapshot?.game || 'eu5';
  const currentGame = games.find(item => item.id === game)!;
  const features = useMemo(() => visibleFeatures(snapshot?.features || [], game, view, search), [snapshot, game, view, search]);
  const groups = useMemo(() => Array.from(new Set(features.map(f => f.group))).map(group => ({ group, features: features.filter(f => f.group === group) })), [features]);
  const working = pending > 0 || !!snapshot?.busy || !!snapshot?.scanning;
  const navigate = (next: View) => { setView(next); setSearch(''); scrollRef.current?.scrollTo(0, 0); };
  const selectGame = async (next: GameId) => {
    if (next !== game && !await run('selectGame', { game: next })) return;
    navigate('custom'); setCollapsed(new Set()); setMenuOpen(false);
  };
  const connect = () => {
    if (!snapshot) return;
    if (snapshot.scanning) void run('disconnect');
    else if (game === 'eu4' && !snapshot.offline) setConfirmEu4(true);
    else void run('connect', { offline: snapshot.offline });
  };
  const pickPath = async () => { setMenuOpen(false); try { const next = await bridge.pickGamePath(game); if (next) setSnapshot(next); } catch (error) { report(error); } };
  const asset = (path: string) => path.startsWith('games/eu4-') ? './eu4.svg' : assets ? `${assets}${path}` : undefined;

  return <div className="app-shell">
    <header className="titlebar">
      <div className="wordmark"><img src={asset("icons/hexshift.png")} alt="" />HEX<span>SHIFT</span></div>
      <button className="icon-button back-button" aria-label="맞춤설정으로 돌아가기" onClick={() => navigate('custom')}><Icon name="back" /></button>
      <label className="global-search"><Icon name="search" /><input ref={searchRef} value={search} onChange={event => { setSearch(event.target.value); if (view === 'library') setView('custom'); }} placeholder="기능 검색" aria-label="기능 검색" onKeyDown={event => { if (event.key === 'Escape') { setSearch(''); event.currentTarget.blur(); } }} /><kbd>Ctrl F</kbd></label>
      <div className="titlebar-status"><span className={snapshot?.connected ? 'status-dot connected' : 'status-dot'} />{snapshot?.connected ? '연결됨' : '개인 라이브러리'}</div>
    </header>
    <aside className="sidebar">
      <div className="selected-game"><img src={asset(`games/${game}-icon.jpg`)} alt="" /><span>{currentGame.title}</span><button className="mini-connect" aria-label="실행 중인 게임에 연결" disabled={!snapshot || (working && !snapshot.scanning) || game === 'elden'} onClick={connect}><Icon name={snapshot?.connected ? 'check' : 'play'} size={15} /></button></div>
      <nav className="main-nav" aria-label="현재 게임 메뉴">
        <Nav active={view === 'custom'} icon="sliders" label="맞춤설정" onClick={() => navigate('custom')} />
        <Nav active={view === 'pinned'} icon="pin" label="고정한 기능" onClick={() => navigate('pinned')} />
        <Nav active={view === 'experimental'} icon="flask" label="테스트 기능" onClick={() => navigate('experimental')} />
      </nav>
      <nav className="utility-nav" aria-label="앱 메뉴">
        <Nav active={view === 'library'} icon="grid" label="라이브러리" onClick={() => navigate('library')} />
        <Nav active={settingsOpen} icon="settings" label="설정" onClick={() => setSettingsOpen(true)} />
        <Nav active={false} icon="folder" label={game === 'eu4' ? '선택 모드 설치' : '내부 모드 폴더'} onClick={() => { if(game==='eu4') setLeadersOpen(true); else void bridge.openInternalFolder().catch(report); }} />
      </nav>
      <div className="library-label">내 게임 <span>{games.length}</span></div>
      <nav className="game-list" aria-label="내 게임">{games.map(item => <button key={item.id} className={`game-link ${item.id === game && view !== 'library' ? 'selected' : ''}`} disabled={working} onClick={() => void selectGame(item.id)}><img src={asset(`games/${item.id}-icon.jpg`)} alt="" /><span>{item.title}</span>{item.id === game && snapshot?.connected && <i className="status-dot connected" />}</button>)}</nav>
      <footer className="sidebar-footer"><img className="tiny-emblem" src={asset("icons/hexshift.png")} alt="" /><div>{update?.status === 'ready' ? '종료 시 업데이트' : update?.status === 'downloading' ? '업데이트 다운로드 중' : 'v' + (update?.current || '…')}<small>오프라인 싱글플레이 전용</small></div></footer>
    </aside>
    <main className={`main-content ${view === 'library' ? 'library-view' : ''}`} style={{ '--hero': assets ? `url("${asset(`games/${game}-hero.jpg`)}")` : 'none' } as CSSProperties}>
      {view === 'library' ? <>
        <div className="library-heading"><span className="eyebrow">YOUR COLLECTION</span><h1>라이브러리</h1><p>플레이할 게임을 선택하고 나만의 설정을 준비하세요.</p></div>
        <div className="library-grid">{games.map(item => <button className="game-card" key={item.id} disabled={working} onClick={() => void selectGame(item.id)}><div className="card-art"><img src={asset(`games/${item.id}-cover.jpg`)} alt="" /><span>{item.badge}</span></div><div className="card-copy"><img src={asset(`games/${item.id}-icon.jpg`)} alt="" /><div><h2>{item.title}</h2><p>{item.subtitle}</p></div><Icon name="chevron" /></div></button>)}</div>
      </> : <>
        <div className="modifier-session-notice" role="note">{game === 'eu4' ? '장군과 제독은 일시정지 후 무료 모집 · 콘솔 창이나 군사 탭을 열 필요가 없습니다.' : '국가 보정은 게임 재시작 후 유지되지 않습니다. 저장 재로드 후 재적용은 검증 중입니다.'}</div><header className="game-header"><img className="game-cover" src={asset(`games/${game}-cover.jpg`)} alt="" /><div className="game-heading"><h1>{currentGame.title}</h1><p><span className={`status-dot ${snapshot?.connected ? 'connected' : ''}`} />{snapshot?.status || '트레이너 준비 중…'}{snapshot?.connected && snapshot.country && <span className="country-tag">{snapshot.country}</span>}</p></div><div className="game-actions"><button className="icon-button help-button" aria-label="사용법" title="사용법" onClick={() => setHelpOpen(true)}><Icon name="info" /></button><button className="icon-button" aria-label="설정" title="설정" onClick={() => setSettingsOpen(true)}><Icon name="sliders" /></button><div className="connection-menu" ref={menuRef}><div className="connect-pill"><button className="connect-button" disabled={!snapshot || (working && !snapshot.scanning) || game === 'elden'} onClick={connect}><Icon name={snapshot?.connected ? 'check' : 'play'} size={17} />{snapshot?.scanning ? '연결 취소' : snapshot?.connected ? '연결됨' : '연결'}</button><button className="connect-dropdown" aria-label="게임 연결 메뉴" aria-expanded={menuOpen} onClick={() => setMenuOpen(value => !value)}><Icon name="chevron" size={16} /></button></div>{menuOpen && <div className="dropdown-menu" role="menu"><p>실행 중인 게임에만 연결합니다</p><button role="menuitem" onClick={() => void pickPath()}>실행 파일 선택</button><button role="menuitem" disabled={!snapshot?.connected || working} onClick={() => { setMenuOpen(false); void run('disconnect'); }}>연결 해제</button><button role="menuitem" disabled={game !== 'eu5' || !snapshot?.connected || working} onClick={() => { setMenuOpen(false); void run('diagnostics'); }}>현재 연결 진단 저장</button></div>}</div></div></header>
        <div className="list-toolbar"><div className="view-tabs"><button className={view === 'custom' ? 'active' : ''} onClick={() => navigate('custom')}>전체 기능 <span>{snapshot?.features.filter(f => f.game === game).length || 0}</span></button><button className={view === 'pinned' ? 'active' : ''} onClick={() => navigate('pinned')}>고정한 기능</button>{view === 'experimental' && <button className="active">테스트 기능</button>}</div><label className="subtle-check"><input type="checkbox" checked={snapshot?.settings.hotkeys ?? false} disabled={!snapshot || working} onChange={event => void run('setPreferences', { hotkeys: event.target.checked })} /><Icon name="keyboard" size={15} /><span>단축키</span></label></div>
        {game === 'eu4' && snapshot && <label className="inline-banner"><input type="checkbox" checked={snapshot.offline} disabled={working} onChange={event => void run('setPreferences',{offline:event.target.checked})}/>비철인 싱글플레이 저장 게임을 불러왔습니다. </label>}
        {game === 'elden' && <div className="inline-banner"><Icon name="info" size={16} /><span>기능 목록이 통합되어 있습니다. 엘든 링 트레이너는 아직 연결 준비 중이에요.</span></div>}
        {view === 'experimental' && <div className="inline-banner testing"><Icon name="flask" size={16} /><span>실제 게임에서 검증 중인 기능입니다. 각 기능의 ⓘ에서 확인 사항을 볼 수 있어요.</span></div>}
        {startupError && <div className="inline-banner error"><Icon name="info" size={16} /><span>{startupError}</span><button onClick={() => { setStartupError(''); void run('snapshot'); }}>다시 시도</button></div>}
        <div className="feature-scroll" ref={scrollRef}>
          {!snapshot && !startupError ? <div className="empty-state"><span className="spinner" /><h2>트레이너를 준비하고 있어요</h2></div> : groups.length ? groups.map(({ group, features: entries }) => {
            const token = `${game}:${group}`, closed = !search && collapsed.has(token);
            return <section key={token} className="feature-group"><button className={`group-heading ${closed ? 'collapsed' : ''}`} aria-expanded={!closed} onClick={() => setCollapsed(previous => { const next = new Set(previous); next.has(token) ? next.delete(token) : next.add(token); return next; })}><Icon name="chevron" size={13} /><span>{group}</span><small>{entries.length}</small></button>{!closed && entries.map(feature => <FeatureRow key={`${game}:${feature.id}`} feature={feature} working={working} run={run} onHotkey={() => setKeyFeature(feature)} />)}</section>;
          }) : <div className="empty-state"><Icon name={view === 'pinned' ? 'pin' : 'search'} size={30} /><h2>{view === 'pinned' ? '자주 쓰는 기능을 고정해 보세요' : '검색 결과가 없어요'}</h2><p>{view === 'pinned' ? '기능 오른쪽의 핀을 누르면 여기에 모입니다.' : '다른 기능 이름으로 검색해 주세요.'}</p><button className="secondary-button" onClick={() => navigate('custom')}>전체 기능 보기</button></div>}
        </div>
        <footer className="statusbar"><span className={snapshot?.busy || snapshot?.scanning ? 'working-text' : ''}>{snapshot?.busy || snapshot?.scanning ? <span className="spinner small" /> : <Icon name="link" size={13} />}{snapshot?.message || '값 조절 → 적용 · 단축키 버튼을 눌러 변경'}</span><span className="statusbar-end">{snapshot?.connected ? '게임 연결됨' : '연결 대기'}</span></footer>
      </>}
    </main>
    {notice && <div className={`notice ${notice.error ? 'notice-error' : ''}`} role={notice.error ? 'alert' : 'status'}><div className="notice-icon"><Icon name={notice.error ? 'info' : 'check'} /></div><div><strong>{notice.heading}</strong><p>{notice.message}</p></div><button className="icon-button" aria-label="알림 닫기" onClick={() => setNotice(null)}><Icon name="close" size={15} /></button></div>}
    {leadersOpen && game === 'eu4' && <Modal title="지휘관 생성 모드" onClose={() => setLeadersOpen(false)}>
      <p className="modal-description">비철인 싱글플레이에서 국가 결정을 누를 때마다 한 명을 생성합니다. 능력치는 사격 / 충격 / 기동 / 공성·봉쇄 순서입니다.</p>
      <ul className="help-steps"><li>장군 · 9999 / 9999 / 9999 / 9999</li><li>제독 · 9999 / 9999 / 9999 / 30</li></ul>
      <p className="modal-description">설치 후 런처의 플레이세트에서 HEXSHIFT Leaders를 활성화하고 게임을 다시 시작하세요. 결정 탭의 HEXSHIFT | Recruit General 또는 HEXSHIFT | Recruit Admiral을 선택하세요. 게임에서 큰 수치가 제한될 수 있습니다.</p>
      <div className="eu4-confirm-actions"><button onClick={() => setLeadersOpen(false)}>닫기</button>
        <button className="connect-button" disabled={leadersInstalled} onClick={() => void bridge.installLeaders().then(() => setLeadersInstalled(true)).catch(report)}>{leadersInstalled?'설치 완료':'모드 설치'}</button>
      </div>
    </Modal>}
    {confirmEu4 && game === 'eu4' && snapshot && <Modal title="EU4 싱글플레이 확인" onClose={() => setConfirmEu4(false)}>
      <p className="modal-description">현재 비철인 오프라인 싱글플레이 게임을 불러오셨나요? 철인 모드나 멀티플레이에서는 연결하지 마세요.</p>
      <div className="eu4-confirm-actions">
        <button onClick={() => setConfirmEu4(false)}>취소</button>
        <button className="connect-button" disabled={working} onClick={() => {
          setConfirmEu4(false);
          void run('connect', { offline: true });
        }}>싱글플레이 확인 후 연결</button>
      </div>
    </Modal>}
    {settingsOpen && snapshot && <Modal title="설정" onClose={() => setSettingsOpen(false)}>{update && <section className="update-info" aria-live="polite">
      <div><strong>설치 버전 {update.current}{update.latest && '  ·  최신 버전 ' + update.latest}</strong>
      <p>{update.description}</p></div>
      <button className="connect-button" disabled={['disabled','checking','downloading','ready','available'].includes(update.status)} onClick={() => void bridge.checkUpdates().then(setUpdate).catch(report)}>업데이트 확인</button>
    </section>}<Preference title="오프라인 싱글플레이 확인" description="싱글플레이 게임에서만 트레이너를 사용합니다." checked={snapshot.offline} disabled={working} onChange={offline => void run('setPreferences', { offline })} /><Preference title="단축키 사용" description="연결된 게임 창이 활성화되어 있을 때만 작동합니다." checked={snapshot.settings.hotkeys} disabled={working} onChange={hotkeys => void run('setPreferences', { hotkeys })} /><Preference title="효과음" description="요청 처리 결과를 소리로 알려줍니다." checked={snapshot.settings.sound} disabled={working} onChange={sound => void run('setPreferences', { sound })} /><Preference title="게임 위 알림" description="게임 위에 결과 알림을 표시합니다. 전체 화면에서는 제한될 수 있습니다." checked={snapshot.settings.toasts} disabled={working} onChange={toasts => void run('setPreferences', { toasts })} /><div className="path-setting"><span>현재 게임 실행 파일</span><code>{game === 'eu5' ? snapshot.settings.eu5Path || '경로 미등록' : game === 'eu4' ? snapshot.settings.eu4Path || '경로 미등록' : snapshot.settings.eldenPath || '경로 미등록'}</code><button className="secondary-button" disabled={working} onClick={() => void pickPath()}>실행 파일 선택</button></div></Modal>}
    {helpOpen && game === 'eu4' && <Modal title="EU4 직접 연결" onClose={() => setHelpOpen(false)}><ol className="help-steps"><li>EU4 1.37.5.0 비철인 싱글플레이에서 일시정지하세요.</li><li>연결 후 플레이 국가 코드를 확인하세요. 게임을 다시 불러오면 재연결하세요.</li><li>장군과 제독은 일시정지 상태에서 게임 내부의 모집 명령을 실행합니다. 한 번 누르면 한 명을 모집하고 명단과 능력치, 비용을 확인합니다. 나머지 13개 항목은 수치를 직접 변경합니다.</li><li>적용 버튼이나 단축키로 변경합니다. 인력은 천 명, 선원은 한 명 단위이며 정통성과 부패도는 최종값입니다. 화면 표시가 늦으면 현재 값과 적용 알림을 확인하세요.</li></ol></Modal>}
    {helpOpen && game !== 'eu4' && <Modal title="HEXSHIFT 사용법" onClose={() => setHelpOpen(false)}><ol className="help-steps"><li><strong>게임을 먼저 실행하세요.</strong><p>싱글플레이 저장 게임을 불러온 다음 오른쪽 위의 연결을 누르세요.</p></li><li><strong>값을 선택하고 적용하세요.</strong><p>− / + 또는 숫자 입력으로 변화량을 정하고 ✓를 누르면 한 번 적용합니다.</p></li><li><strong>지속 효과는 켜짐 / 꺼짐으로 관리하세요.</strong><p>숫자를 수정한 뒤 ✓를 누르면 새 값으로 켭니다. 꺼짐을 누르면 지속 적용을 중지합니다.</p></li><li><strong>자주 쓰는 기능에 단축키를 지정하세요.</strong><p>단축키 버튼을 누르고 원하는 키 조합을 입력하세요. 게임 창이 활성화된 동안만 동작합니다.</p></li></ol><div className="inline-banner"><Icon name="info" size={16} /><span>게임 버전과 현재 플레이 국가를 확인한 뒤 연결합니다. 연결 버튼은 게임을 실행하지 않습니다.</span></div></Modal>}
    {keyFeature && <HotkeyModal feature={keyFeature} run={run} onClose={() => setKeyFeature(null)} />}
  </div>;
}

function Nav({ active, icon, label, onClick }: { active: boolean; icon: IconName; label: string; onClick: () => void }) { return <button className={`nav-link ${active ? 'active' : ''}`} onClick={onClick}><Icon name={icon} /><span>{label}</span></button>; }
function FeatureRow({ feature: f, working, run, onHotkey }: { feature: Feature; working: boolean; run: Run; onHotkey: () => void }) {
  const [draft, setDraft] = useState(formatValue(f.value, f.step));
  const [editing, setEditing] = useState(false);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => { if (!editing) setDraft(formatValue(f.value, f.step)); }, [f.value, f.step, editing]);
  const held = f.status === 'experimental-validation-hold';
  const unavailable = held || f.mode === 'pending' || f.mode === 'internal';
  const disabled = unavailable || !f.ready || working;
  const numeric = !['toggle', 'action'].includes(f.kind);
  const commit = async () => {
    const value = boundedValue(draft, f);
    if (value === null) { setInvalid(true); return false; }
    setInvalid(false); setDraft(formatValue(value, f.step));
    if (value === f.value) return true;
    return !!await run('setValue', { id: f.id, value });
  };
  const step = async (direction: number) => {
    const value = steppedValue(boundedValue(draft, f) ?? f.value, direction, f);
    setDraft(formatValue(value, f.step)); setInvalid(false);
    await run('setValue', { id: f.id, value });
  };
  const apply = async () => { if (numeric && !await commit()) return; await run(f.kind === 'modifier' ? 'setEnabled' : 'apply', f.kind === 'modifier' ? { id: f.id, enabled: true } : { id: f.id }); };
  const enable = async (enabled: boolean) => { if (enabled && numeric && !await commit()) return; await run('setEnabled', { id: f.id, enabled }); };
  const hint = `${f.hint || ''}${numeric ? `\n범위 ${f.min} ~ ${f.max} · ${f.step} 단위` : ''}${f.current != null ? `\n현재 값: ${f.current}` : ''}`.trim();
  return <div className={`feature-row ${f.enabled ? 'enabled' : ''} ${unavailable ? 'unavailable' : ''}`} data-feature={f.id}>
    <div className="feature-name"><Icon name="bolt" size={15} /><span>{f.label}</span>{f.game === 'eu4' && <small style={{color:'#87bfb7',whiteSpace:'nowrap'}}>{f.kind === 'action' ? (f.id === 'EU4_general' ? '9999 × 4' : '9999 × 3 / 30') : f.id === 'EU4_manpower' ? '천 명' : f.id === 'EU4_sailors' ? '명' : ['EU4_legitimacy','EU4_corrupt'].includes(f.id) ? '최종값' : '증감'}</small>}{held && <small title={hint}>재검증 대기</small>}<button className="feature-info" aria-label={`${f.label} 설명`} title={hint || '게임을 먼저 연결해 주세요.'}><Icon name="info" size={14} /></button></div>
    <div className="feature-controls">
      {numeric && <div className={`step-input ${invalid ? 'invalid' : ''}`} title={`${f.min} ~ ${f.max} · ${f.step} 단위`}><button aria-label={`${f.label} 감소`} disabled={unavailable || working} onMouseDown={event => event.preventDefault()} onClick={() => void step(-1)}>−</button><input aria-label={`${f.label} 적용값`} aria-invalid={invalid} inputMode="decimal" value={draft} disabled={unavailable || working} onChange={event => { setDraft(event.target.value); setInvalid(false); }} onFocus={() => setEditing(true)} onBlur={() => { setEditing(false); void commit(); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void commit(); } if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); void step(event.key === 'ArrowUp' ? 1 : -1); } if (event.key === 'Escape') { setDraft(formatValue(f.value, f.step)); setInvalid(false); event.currentTarget.blur(); } }} /><button aria-label={`${f.label} 증가`} disabled={unavailable || working} onMouseDown={event => event.preventDefault()} onClick={() => void step(1)}>+</button></div>}
      {f.kind !== 'toggle' && <button className={`apply-button ${f.kind === 'action' ? 'text-apply' : ''}`} aria-label={`${f.label} 적용`} title={disabled ? f.ready ? '요청 처리 중' : '게임 연결 후 적용할 수 있습니다' : '현재 선택한 값 적용'} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => void apply()}>{f.kind === 'action' ? '적용' : <Icon name="check" size={14} />}</button>}
      {(f.kind === 'toggle' || f.kind === 'modifier') && <div className="toggle-segment" aria-label={`${f.label} 상태`}><button aria-pressed={!f.enabled} className={!f.enabled ? 'selected' : ''} disabled={unavailable || !f.ready || (!f.enabled && !(working && f.id === 'A11')) || (working && f.id !== 'A11')} onClick={() => void enable(false)}>꺼짐</button><button aria-pressed={f.enabled} className={f.enabled ? 'selected on' : ''} disabled={disabled || f.enabled} onMouseDown={event => event.preventDefault()} onClick={() => void enable(true)}>켜짐</button></div>}
      <button className={`hotkey-button ${f.hotkey ? 'assigned' : ''}`} title={f.game === 'eu4' ? '클릭하여 단축키 변경 · 한 번 누를 때마다 수치 1회 적용' : held ? hint : `클릭하여 단축키 변경 · ${f.kind === 'number' || f.kind === 'action' ? '꾹 누르면 0.4초 후부터 0.2초 간격으로 반복 적용. 키를 놓으면 추가 반복 중지.' : '한 번 누를 때마다 켜짐 / 꺼짐 전환.'}`} disabled={unavailable || working} onClick={onHotkey}>{held ? '재검증 대기' : unavailable ? f.mode === 'internal' ? '게임 내부' : '연결 준비 중' : f.hotkey?.label || '단축키 지정'}</button>
    </div>
    <button className={`pin-button ${f.pinned ? 'pinned' : ''}`} aria-label={`${f.label} ${f.pinned ? '고정 해제' : '고정'}`} aria-pressed={f.pinned} disabled={working} onClick={() => void run('setPinned', { id: f.id, pinned: !f.pinned })}><Icon name="pin" size={15} /></button>
  </div>;
}
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement;
    ref.current?.focus();
    return () => previous?.focus?.();
  }, []);
  return <div className="modal-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}><div className="modal" role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} ref={ref} onKeyDown={event => {
    if (event.key !== 'Tab') return;
    const elements = Array.from(ref.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), [tabindex="0"]') || []);
    if (!elements.length) return;
    const first = elements[0], last = elements[elements.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === ref.current)) { event.preventDefault(); last.focus(); }
    if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }}><div className="modal-heading"><h2>{title}</h2><button className="icon-button" aria-label="닫기" onClick={onClose}><Icon name="close" /></button></div>{children}</div></div>;
}
function Preference({ title, description, checked, disabled, onChange }: { title: string; description: string; checked: boolean; disabled: boolean; onChange: (value: boolean) => void }) { return <label className="preference"><span><strong>{title}</strong><small>{description}</small></span><input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={event => onChange(event.target.checked)} /><i aria-hidden="true" /></label>; }
function HotkeyModal({ feature, run, onClose }: { feature: Feature; run: Run; onClose: () => void }) {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [selected, setSelected] = useState(0);
  const [heldMods, setHeldMods] = useState(0);
  const choices = [['Shift',4],['Ctrl',2],['Alt',1]] as const;
  const save = useCallback(async (vk: number, mod: number) => { setSaving(true); const result = await run('setHotkey', { id: feature.id, vk, mod }); if (result) onClose(); else { setSaving(false); setError('단축키를 저장하지 못했습니다. 다른 조합을 선택해 주세요.'); } }, [feature.id, run, onClose]);
  useEffect(() => {
    let lastShiftUp = -Infinity;
    const mods = (e: KeyboardEvent) => (e.shiftKey ? 4 : 0) | (e.ctrlKey ? 2 : 0) | (e.altKey ? 1 : 0);
    const release = (e: KeyboardEvent) => {
      if (e.key === 'Shift') lastShiftUp = e.timeStamp;
      setHeldMods(mods(e));
    };
    const reset = () => { setHeldMods(0); lastShiftUp = -Infinity; };
    const handle = (event: KeyboardEvent) => {
      if (event.key === 'Tab' || (event.target instanceof HTMLButtonElement && ['Enter',' '].includes(event.key))) return;
      setHeldMods(mods(event));
      event.preventDefault(); event.stopPropagation();
      if (event.repeat || saving) return;
      if (event.key === 'Escape') { onClose(); return; }
      if (event.key === 'Delete' && !event.ctrlKey && !event.altKey && !event.shiftKey) { void save(0, 0); return; }
      // Num Lock can synthesize Shift-up immediately before a keypad navigation key.
      const shiftedPad = (event.location === 3 || event.code.startsWith('Numpad')) &&
        !/^[0-9]$/.test(event.key) && event.timeStamp - lastShiftUp < 35;
      const combo = hotkeyFromEvent(event, selected | (shiftedPad ? 4 : 0));
      if (combo) void save(combo.vk, combo.mod);
      else if (!['Control', 'Alt', 'Shift', 'Meta'].includes(event.key)) setError('문자·숫자 키에는 Ctrl, Alt 또는 Shift를 함께 사용하세요.');
    };
    document.addEventListener('keydown', handle, true);
    document.addEventListener('keyup', release, true);
    window.addEventListener('blur', reset);
    return () => {
      document.removeEventListener('keydown', handle, true);
      document.removeEventListener('keyup', release, true);
      window.removeEventListener('blur', reset);
    };
  }, [save, saving, onClose, selected]);
  return <Modal title="단축키 지정" onClose={onClose}><p className="modal-description">{feature.label}</p><div className="key-capture">
    <strong>{saving ? '저장 중…' : '조합을 직접 누르거나 아래에서 선택하세요'}</strong>
    <div className="mod-choices" role="group" aria-label="보조키 복수 선택">
      {choices.map(([name,bit]) => <button key={name} type="button" disabled={saving}
        aria-pressed={!!((selected | heldMods) & bit)} onClick={() => {setSelected(prev => prev ^ bit);setError('');}}>{name}</button>)}
    </div>
    <span>현재 {feature.hotkey?.label || '지정된 단축키 없음'}</span>
  </div>
  <div className="pad-choices" role="group" aria-label="숫자패드 선택 즉시 저장">
    {[1,2,3,4,5,6,7,8,9,0].map(n => <button key={n} type="button" disabled={saving}
      onClick={() => void save(96+n,selected | heldMods)}>Num {n}</button>)}
  </div>
  <p className="pad-tip">보조키를 여러 개 선택할 수 있어요. 기본 키를 누르거나 숫자패드 버튼을 클릭하면 바로 저장됩니다.</p>{error && <p className="field-error">{error}</p>}<div className="key-instructions"><span><kbd>Esc</kbd> 취소</span><span><kbd>Delete</kbd> 지정 해제</span></div><button className="secondary-button full-width" disabled={saving || !feature.hotkey} onClick={() => void save(0, 0)}>단축키 해제</button></Modal>;
}
