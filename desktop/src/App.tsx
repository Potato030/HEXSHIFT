import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { boundedValue, disconnectedSnapshot, previewEu5Build, formatValue, hotkeyFromEvent, steppedValue, visibleFeatures, type Feature, type GameId, type Notice, type Snapshot, type View } from './model';

import { Icon, type IconName } from './Icon';
import { Settings } from './Settings';
import { useRecording, type Recording } from './useRecording';
import { Library, GameArt, PlainGame } from './Library';
import { buildLibrary, sidebarGroups, type LibraryGame } from './libraryModel';
import { PlayControl } from './PlayControl';
import { GameFacts, GameToolbar } from './GameToolbar';
import { playHint, clockText, connectionId, nextSessions, pushEvent, savedEffects, setMembership, type Context, type Section, type Session, type HistoryItem } from './controlModel';
import type { DesktopOptions, GameSource, LibraryInfo, PlayProgress, UpdateState } from '../shared/types';

const bridge = window.hexshift;
type Run = Context['run'];
function isSnapshot(value: unknown): value is Snapshot { return !!value && typeof value === 'object' && Array.isArray((value as Snapshot).features); }

export default function App() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [assets, setAssets] = useState('');
  const [requestedView, setView] = useState<View>('custom');
  const [search, setSearch] = useState('');
  const [pending, setPending] = useState(0);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [startupError, setStartupError] = useState('');
  const [update, setUpdate] = useState<UpdateState | null>(null);
  const [section, setSection] = useState<Section|null>(null);
  const [options, setOptions] = useState<DesktopOptions|null>(null);
  const [library,setLibrary]=useState<LibraryInfo>({games:{},extra:[]});
  const [plainId,setPlainId]=useState<string|null>(null);
  const [plainBusy,setPlainBusy]=useState(false);
  const [playState,setPlayState]=useState<PlayProgress|null>(null);
  const [playConfirm,setPlayConfirm]=useState(false);
  const [rememberSolo,setRememberSolo]=useState(false);
  const info=library.games;
  const [events, setEvents] = useState<HistoryItem[]>([]);
  const [sessions, setSessions] = useState<Session[]>([]);
  const [review, setReview] = useState<string|null>(null);
  const [restoring, setRestoring] = useState(false);
  const lastConnection = useRef('');
  const settingsOpen = section!==null;
  const [leadersOpen, setLeadersOpen] = useState(false);
  const [leadersInstalled, setLeadersInstalled] = useState(false);
  const [confirmEu4, setConfirmEu4] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [keyFeature, setKeyFeature] = useState<Feature | null>(null);

  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const snapshotRef = useRef(snapshot); snapshotRef.current = snapshot;
  const noticeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const scrollRef = useRef<HTMLDivElement>(null);
  const sidebarLibrary = useRef<HTMLDivElement>(null);

  const showNotice = useCallback((next: Notice) => {
    const entry={...next,time:Date.now()};
    setEvents(previous=>pushEvent(previous,entry));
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
  const video = useRecording(showNotice,report);

  useEffect(() => {
    if (!bridge) { setStartupError('데스크톱 연결을 사용할 수 없습니다. HEXSHIFT 실행 파일로 시작해 주세요.'); return; }
    let active = true;
    bridge.getOptions().then(value=>{
      if(!active) return;
      setOptions(value);
      if(value.startInLibrary) setView('library');
    }).catch(report);
    let turn=0;
    const refresh=()=>{
      const token=++turn;
      return bridge.libraryInfo().then(value=>{if(active && token===turn)setLibrary(value);}).catch(report);
    };
    bridge.playStatus().then(v=>{if(active)setPlayState(v);}).catch(report);
    void refresh();
    window.addEventListener('focus',refresh);
    bridge.updateStatus().then(value => { if (active) setUpdate(value); }).catch(report);
    bridge.getAssets().then(value => { if (active) setAssets(value); }).catch(report);
    bridge.request('snapshot').then(value => { if (active && isSnapshot(value)) setSnapshot(value); }).catch(error => { if (active) setStartupError(String(error)); });
    const unsubscribe = bridge.subscribe(event => {
      if (event.event === 'update') { setUpdate(event.data as UpdateState); return; }
      if (!active) return;
      if (event.event==='play'){
        setPlayState(event.data);
        setPlayConfirm(event.data?.phase==='confirm');
        return;
      }
      if (event.event === 'state' && isSnapshot(event.data)) { setSnapshot(event.data); setStartupError(''); }
      if (event.event === 'notice') showNotice(event.data as Notice);
      if (event.event === 'engineError' || event.event === 'engine-error') {
        const message = event.data && typeof event.data === 'object' && 'message' in event.data ? String(event.data.message) : String(event.data);
        setSnapshot(previous => previous ? disconnectedSnapshot(previous, message) : previous);
        setStartupError(message); setPending(0); report(new Error(message));
      }
    });
    return () => { active = false; window.removeEventListener('focus', refresh); unsubscribe(); if (noticeTimer.current) clearTimeout(noticeTimer.current); };
  }, [report, showNotice]);
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !keyFeature && !restoring) {
        if (review!==null) { setReview(null); return; }
        if(playConfirm){setPlayConfirm(false);void bridge.cancelPlay().catch(report);return;}
        setSection(null); setHelpOpen(false); setConfirmEu4(false); setLeadersOpen(false);
      }
      if (!keyFeature && !settingsOpen && review===null && !helpOpen && !leadersOpen && !confirmEu4 &&
          (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'f') {
        event.preventDefault();(document.querySelector<HTMLInputElement>('.library-search input')||searchRef.current)?.focus();
      }
    };
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [keyFeature,settingsOpen,review,helpOpen,leadersOpen,confirmEu4,restoring,playConfirm,report]);

  const game = snapshot?.game || 'eu5';
  const libraryItems=useMemo(()=>buildLibrary(library,options,assets),[library,options,assets]);
  const plain=libraryItems.find(item=>item.id===plainId&&!item.game);
  const currentGame=plain || libraryItems.find(item=>item.game===game)!;
  const view=requestedView==='supported'&&!currentGame.profile?.resourceIds&&!snapshot?.eu5Profile?.resourceIds?'custom':requestedView;
  const searchGames=view==='library'||!!plain;
  const searchLabel=searchGames?'게임 검색':'기능 검색';
  const progress=playState?.game===game?playState:null;
  const source:GameSource=options?.customFiles[game] && (options.localGames.includes(game)||!info[game]?.installed)?'local':'steam';
  const canLaunch=source==='local'||!!info[game]?.installed;
  const displayState=useMemo(()=>previewEu5Build(snapshot,currentGame.profile),[snapshot,currentGame.profile]);
  const eu5Build=displayState?.eu5Profile;
  const availableCount=eu5Build?.resourceIds?.length;
  const gameCount=snapshot?.features.filter(f=>f.game===game).length||0;
  const features = useMemo(() => visibleFeatures(displayState?.features || [], game, view, search), [displayState, game, view, search]);
  const groups = useMemo(() => Array.from(new Set(features.map(f => f.group))).map(group => ({ group, features: features.filter(f => f.group === group) })), [features]);
  const working = restoring || pending > 0 || !!snapshot?.busy || !!snapshot?.scanning;
  const navigate = (next: View) => { setView(next); setSearch(''); scrollRef.current?.scrollTo(0, 0); };
  const selectGame = async (next: GameId) => {
    if (next !== game && !await run('selectGame', { game: next })) return;
    setPlainId(null); navigate('custom'); setCollapsed(new Set()); setReview(null);
  };
  const connect = () => {
    if (!snapshot) return;
    if (snapshot.connected || snapshot.scanning) void run('disconnect');
    else if (game === 'eu4' && !snapshot.offline) setConfirmEu4(true);
    else void run('connect', { offline: snapshot.offline });
  };
  const pickPath = async (file?:File) => {
    try {
      const next = file ? await bridge.dropGamePath(game,file) : await bridge.pickGamePath(game);
      if (next) {setSnapshot(next);setOptions(await bridge.getOptions());setLibrary(await bridge.libraryInfo());}
    } catch (error) { report(error); }
  };
  const change = (patch:Partial<DesktopOptions>) => {void bridge.setOptions(patch).then(setOptions).catch(report);};
  const {favorites,others}=useMemo(()=>sidebarGroups(libraryItems,options),[libraryItems,options]);
  const [opening,setOpening]=useState(false);
  const cancelPlay=()=>{setPlayConfirm(false);void bridge.cancelPlay().catch(report);};
  const play=async(auto=true)=>{
    if(progress){cancelPlay();return;}
    if(!snapshot||opening)return;
    if(snapshot.connected||snapshot.scanning){connect();return;}
    if(!snapshot.processRunning&&!canLaunch){
      if(info[game])void bridge.openStore(game,'steam').catch(report);
      else setSection('game');
      return;
    }
    setOpening(true);
    try{
      if(currentGame.incompatible||game==='elden')auto=false;
      if(auto&&!snapshot.offline){
        if(options?.rememberSolo.includes(game)){
          if(!await run('setPreferences',{offline:true}))return;
        }else setRememberSolo(false);
      }
      await bridge.play(game,source,auto);
    }catch(e){setPlayConfirm(false);report(e);}
    finally{setOpening(false);}
  };
  const openGame=async(item:LibraryGame)=>{
    if(item.id===currentGame.id){navigate('custom');return;}
    if(progress)await bridge.cancelPlay();
    if(item.game){await selectGame(item.game);return;}
    if(snapshot?.connected&&!await run('disconnect'))return;
    setPlainId(item.id);navigate('custom');setReview(null);
  };
  const launchPlain=async(item:LibraryGame)=>{
    if(plainBusy)return;
    setPlainBusy(true);
    try{
      if(!item.installed)await bridge.openStore(item.id,'steam');
      else {
        await bridge.playExtra(item.id);
        showNotice({heading:item.title,message:item.id==='bsg_eft'?'Battlestate Games 런처에서 게임을 시작하세요.':item.source+'에 실행을 요청했습니다. 치트는 미구현입니다.',error:false});
      }
    }catch(e){report(e);}finally{setPlainBusy(false);}
  };
  const star=(id:string)=>{
    if(!options)return;
    if(!options.favorites.includes(id))sidebarLibrary.current?.scrollTo(0,0);
    change({favorites:setMembership(options.favorites,id),hiddenGames:options.hiddenGames.filter(value=>value!==id)});
  };
  const controls:Context|null = options ? {
    state:displayState, game, working:working||opening||!!progress, options, update, run, change, report, connect, pick:pickPath,
    source,progress,play,cancelPlay,plain,incompatible:!!currentGame.incompatible,
    selectSource:next=>change({localGames:next==='local'?Array.from(new Set([...options.localGames,game])):options.localGames.filter(id=>id!==game)}),
    check:()=>void bridge.checkUpdates().then(setUpdate).catch(report), open:setSection,
    toggleList:name=>{if(name==='favorites'){star(currentGame.id);return;}
      if(name==='hiddenGames'||name==='hiddenArt')change({[name]:setMembership(options[name],currentGame.id)});
      else change({[name]:setMembership(options[name],game)});},
    help:()=>setHelpOpen(true), info:info[game]||null, events, sessions,
    clearEvents:()=>setEvents([]), clearSessions:()=>setSessions(list=>list.filter(s=>!s.end)),
  } : null;
  const sidebar=(items:LibraryGame[],favorite:boolean)=><section className={favorite?'sidebar-favorites':'sidebar-others'}>
    <div className="library-label"><Icon name={favorite?'star':'grid'} size={16}/>{favorite?'즐겨찾기':'내 게임'}<span>{items.length}</span>
      {!favorite&&options&&<button title={options.librarySort==='recent'?'이름 순으로 정렬':'최근 플레이 순으로 정렬'} aria-label="내 게임 정렬"
        onClick={()=>change({librarySort:options.librarySort==='recent'?'title':'recent'})}>⇅</button>}</div>
    <nav className="game-list" aria-label={favorite?'즐겨찾기':'내 게임'}>{items.map(item=>
      <button key={item.id} className={'game-link '+(item.id===currentGame.id&&view!=='library'?'selected':'')} data-game={item.id}
        title={item.title} disabled={working&&!progress||progress?.phase==='canceling'||opening||plainBusy} onClick={()=>void openGame(item).catch(report)}>
        <GameArt item={item} kind="icon"/><span>{item.title}</span>
        {item.game===game&&snapshot?.connected&&<i className="status-dot connected"/>}
      </button>)}</nav>
  </section>;
  const sessionId = connectionId(snapshot);
  const saved = savedEffects(displayState);
  useEffect(()=>{
    const now=Date.now();
    setSessions(previous=>nextSessions(previous,sessionId?game:null,now));
  },[game,sessionId]);
  useEffect(()=>{
    if(review!==null && review!==sessionId && !restoring) setReview(null);
    if(!sessionId){lastConnection.current='';return;}
    if(lastConnection.current===sessionId || working || !snapshot || !controls || settingsOpen || keyFeature || leadersOpen || helpOpen)return;
    lastConnection.current=sessionId;
    if(saved.some(s=>s.available)) setReview(sessionId);
  },[snapshot,sessionId,review,working,settingsOpen,keyFeature,leadersOpen,helpOpen,restoring,options]);
  async function restore(selected:string[]) {
    if(!snapshot || !sessionId || working || sessionId!==review || !selected.length) return;
    setRestoring(true);
    try {
      let latest=snapshot;
      for(const id of selected) {
        if(connectionId(latest)!==review || !savedEffects(latest).some(row=>row.available && row.feature.id===id)) return;
        const next=await run('restoreSavedMode',{id,game,processId:snapshot.processId,country:snapshot.country});
        if(!next) return;
        latest=next;
      }
      setReview(null);
      showNotice({heading:'모드 복원 완료',message:'저장한 지속 기능 '+selected.length+'개를 적용했습니다.',error:false});
    } finally {setRestoring(false);}
  }
  const asset = (path: string) => assets ? `${assets}${path}` : undefined;

  return <div className={['app-shell','tone-'+(options?.theme||'mint'),options?.contrast&&'high-contrast',
    options?.largeText&&'large-text',options?.reduceMotion&&'reduce-motion',options?.hiddenKeys.includes(game)&&'hide-keys'].filter(Boolean).join(' ')}>
    <header className="titlebar">
      <div className="wordmark"><img src={asset("icons/hexshift.png")} alt="" />HEX<span>SHIFT</span></div>
      <button className="icon-button back-button" aria-label="맞춤설정으로 돌아가기" onClick={() => navigate('custom')}><Icon name="back" /></button>
      <label className="global-search"><Icon name="search" /><input ref={searchRef} value={search} onChange={event => { setSearch(event.target.value); if (plain) setView('library'); }} placeholder={searchLabel} aria-label={searchLabel} onKeyDown={event => { if (event.key === 'Escape') { setSearch(''); event.currentTarget.blur(); } }} /><kbd>Ctrl F</kbd></label>
      {(video.phase==='recording'||video.phase==='saving') && <RecordStatus video={video}/>}
      <div className="titlebar-status"><span className={snapshot?.connected ? 'status-dot connected' : 'status-dot'} />{snapshot?.connected ? '연결됨' : '개인 라이브러리'}<button className="icon-button" aria-label="알림 기록" title="알림 기록" onClick={()=>setSection('alerts')}><Icon name="bell" size={16}/>{events.length>0&&<i/>}</button><button className="icon-button" aria-label="일반 설정" title="설정" onClick={()=>setSection('general')}><Icon name="settings" size={16}/></button></div>
    </header>
    <aside className="sidebar">
      <div className="selected-game">
        <GameArt item={currentGame} kind="icon"/><span title={currentGame.title}>{currentGame.title}</span>
        <button className="mini-options" aria-label="선택한 게임 설정" onClick={()=>setSection('game')}><Icon name="more" size={15}/></button>
        <button className="mini-connect" aria-label={plain?(plain.id==='bsg_eft'?'런처 열기':plain.installed?'모드 없이 실행':'상점 열기'):progress?'실행 대기 취소':snapshot?.connected?'연결 해제':snapshot?.processRunning?'실행 중인 게임에 연결':source==='local'?'등록된 게임 실행':canLaunch?'Steam에서 플레이':'게임 출처 확인'}
          disabled={plain?plainBusy:!snapshot||opening||progress?.phase==='canceling'||(!progress&&working&&!snapshot.scanning)||((game==='elden'||currentGame.incompatible)&&snapshot.processRunning&&!snapshot.connected&&!progress)}
          onClick={()=>{navigate('custom');if(plain)void launchPlain(plain);else play();}}>
          <Icon name={progress?'stop':snapshot?.connected?'check':'play'} size={15}/>
        </button>
      </div>
      <nav className="main-nav" aria-label="현재 게임 메뉴">
        <Nav active={view === 'custom'||view==='supported'} icon="sliders" label="맞춤설정" onClick={() => navigate('custom')} />
        {!plain&&<><Nav active={view === 'pinned'} icon="pin" label="고정한 기능" onClick={() => navigate('pinned')} />
        <Nav active={view === 'experimental'} icon="flask" label="테스트 기능" onClick={() => navigate('experimental')} /></>}
      </nav>
      <nav className="utility-nav" aria-label="앱 메뉴">
        <Nav active={view === 'library'} icon="grid" label="라이브러리" onClick={() => navigate('library')} />
        <Nav active={settingsOpen} icon="settings" label="설정" onClick={() => setSection('general')} />
        {!plain&&game!=='elden'&&<Nav active={false} icon="folder" label={game === 'eu4' ? '선택 모드 설치' : '내부 모드 폴더'} onClick={() => { if(game==='eu4') setLeadersOpen(true); else void bridge.openInternalFolder().catch(report); }} />}
      </nav>
      <div className="sidebar-library" ref={sidebarLibrary}>
        {favorites.length>0&&sidebar(favorites,true)}
        {sidebar(others,false)}
      </div>
      <footer className="sidebar-footer"><img className="tiny-emblem" src={asset("icons/hexshift.png")} alt="" /><div>{update?.status === 'ready' ? '종료 시 업데이트' : update?.status === 'downloading' ? '업데이트 다운로드 중' : 'v' + (update?.current || '…')}<small>오프라인 싱글플레이 전용</small></div></footer>
    </aside>
    <main className={'main-content '+(view==='library'?'library-view':plain?'plain-view':'')}
      style={{'--hero':!options?.hiddenArt.includes(currentGame.id) && (plain?.hero||currentGame.header)?'url("'+(plain?.hero||currentGame.header)+'")':'none'} as CSSProperties}>
      {view==='library'?options&&<Library items={libraryItems} options={options} query={search} setQuery={setSearch} change={change} open={item=>void openGame(item).catch(report)}
        working={working&&!progress||opening||plainBusy} star={star}/>:plain?
        <PlainGame key={plain.id} item={plain} star={()=>star(plain.id)} launch={()=>void launchPlain(plain)} settings={()=>setSection('game')}
          busy={plainBusy} hidden={!!options?.hiddenArt.includes(plain.id)}/>:<>
        {currentGame.incompatible?<div className="modifier-session-notice" role="note">현재 설치된 게임 버전은 치트 연결을 지원하지 않습니다. 플레이를 누르면 게임만 실행합니다.</div>:
          availableCount?<div className="modifier-session-notice build-support" role="note">EU5 빌드 {eu5Build?.steamBuild} · 직접 연결 {availableCount}개 지원 · {gameCount-availableCount}개 재검증 대기 · 오프라인 싱글플레이 전용</div>:
          (game === 'eu4' || game === 'eu5') && <div className="modifier-session-notice" role="note">{game === 'eu4' ? '장군과 제독은 일시정지 후 무료 모집 · 콘솔 창이나 군사 탭을 열 필요가 없습니다.' : '국가 보정은 게임 재시작 후 유지되지 않습니다. 저장 재로드 후 재적용은 검증 중입니다.'}</div>}
        <header className="game-header">
          <img className="game-cover" src={currentGame.cover} alt="" />
          <div className="game-heading"><h1 title={currentGame.title}>{currentGame.title}</h1>
            {controls&&<PlayControl ctx={controls} key={game}/>}
          </div>
          {controls && <><GameToolbar key={game} ctx={controls} review={()=>setReview(sessionId)} video={video}/><GameFacts ctx={controls}/></>}
        </header>
        {progress&&<div className="play-progress" role="status"><span className="spinner small"/><span>{playHint(progress)}</span>
          {progress.phase==='confirm'&&<button onClick={()=>setPlayConfirm(true)}>싱글플레이 확인</button>}
          <button disabled={progress.phase==='canceling'} onClick={cancelPlay}>대기 취소</button>
        </div>}
        <div className="list-toolbar"><div className="view-tabs"><button className={view === 'custom' ? 'active' : ''} onClick={() => navigate('custom')}>전체 기능 <span>{gameCount}</span></button>
          {!!availableCount&&<button className={'view-supported'+(view==='supported'?' active':'')} onClick={()=>navigate('supported')}>지원 기능 <span>{availableCount}</span></button>}
          <button className={view === 'pinned' ? 'active' : ''} onClick={() => navigate('pinned')}>고정한 기능</button>{view === 'experimental' && <button className="active">테스트 기능</button>}</div><label className="subtle-check" title={snapshot?.settings.hotkeys?"이 게임의 단축키 사용":"설정에서 전체 단축키를 켜세요."}><input type="checkbox" checked={game!=='elden' && !!snapshot?.settings.hotkeys && !!snapshot.settings.gameHotkeys} disabled={!snapshot?.settings.hotkeys || working || game==='elden'} onChange={event => void run('setGameHotkeys', { game, enabled: event.target.checked })} /><Icon name="keyboard" size={15} /><span>단축키</span></label></div>
        {game === 'eu4' && snapshot && <label className="inline-banner"><input type="checkbox" checked={snapshot.offline||!!options?.rememberSolo.includes(game)} disabled={working}
          onChange={event=>{
            if(!event.target.checked&&options?.rememberSolo.includes(game))change({rememberSolo:options.rememberSolo.filter(id=>id!==game)});
            void run('setPreferences',{offline:event.target.checked});
          }}/>비철인 오프라인 싱글플레이에서만 연결합니다.</label>}
        {game === 'elden' && <div className="inline-banner"><Icon name="info" size={16} /><span>치트 미구현 · 기능 목록을 미리 볼 수 있습니다. 플레이는 모드 없이 실행됩니다.</span></div>}
        {view === 'experimental' && <div className="inline-banner testing"><Icon name="flask" size={16} /><span>실제 게임에서 검증 중인 기능입니다. 각 기능의 ⓘ에서 확인 사항을 볼 수 있어요.</span></div>}
        {startupError && <div className="inline-banner error"><Icon name="info" size={16} /><span>{startupError}</span><button onClick={() => { setStartupError(''); void run('snapshot'); }}>다시 시도</button></div>}
        <div className="feature-scroll" ref={scrollRef}>
          {!snapshot && !startupError ? <div className="empty-state"><span className="spinner" /><h2>트레이너를 준비하고 있어요</h2></div> : groups.length ? groups.map(({ group, features: entries }) => {
            const token = `${game}:${group}`, closed = !search && collapsed.has(token);
            return <section key={token} className="feature-group"><button className={`group-heading ${closed ? 'collapsed' : ''}`} aria-expanded={!closed} onClick={() => setCollapsed(previous => { const next = new Set(previous); next.has(token) ? next.delete(token) : next.add(token); return next; })}><Icon name="chevron" size={13} /><span>{group}</span><small>{entries.length}</small></button>{!closed && entries.map(feature => <FeatureRow key={`${game}:${feature.id}`} feature={feature} working={working} run={run} onHotkey={() => setKeyFeature(feature)} />)}</section>;
          }) : <div className="empty-state"><Icon name={view === 'pinned' ? 'pin' : 'search'} size={30} /><h2>{view === 'pinned' ? '자주 쓰는 기능을 고정해 보세요' : '검색 결과가 없어요'}</h2><p>{view === 'pinned' ? '기능 오른쪽의 핀을 누르면 여기에 모입니다.' : '다른 기능 이름으로 검색해 주세요.'}</p><button className="secondary-button" onClick={() => navigate('custom')}>전체 기능 보기</button></div>}
        </div>
        <footer className="statusbar"><span className={snapshot?.busy || snapshot?.scanning ? 'working-text' : ''}>{snapshot?.busy || snapshot?.scanning ? <span className="spinner small" /> : <Icon name="link" size={13} />}{progress?playHint(progress):snapshot?.message || snapshot?.status || '연결 대기'}</span><span className="statusbar-end">{snapshot?.connected ? '연결됨 · '+snapshot.country : progress?'실행 대기':'연결 대기'}</span></footer>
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
    {playConfirm && snapshot && !snapshot.offline && <Modal title="싱글플레이 자동 연결" onClose={cancelPlay}>
      <p className="modal-description">이번 게임을 {game==='eu4'?'비철인 ':''}오프라인 싱글플레이로 진행하시나요? 확인하면 게임에서 국가를 불러올 때 자동으로 연결합니다.</p>
      <label className="remember-solo"><input type="checkbox" checked={rememberSolo} onChange={e=>setRememberSolo(e.target.checked)}/>이 게임은 다음에도 싱글플레이로만 사용합니다</label>
      <div className="eu4-confirm-actions">
        <button onClick={cancelPlay}>게임만 실행</button>
        <button className="connect-button" onClick={async()=>{
          if(await run('setPreferences',{offline:true})){
            if(rememberSolo&&options)change({rememberSolo:Array.from(new Set([...options.rememberSolo,game]))});
            setPlayConfirm(false);
          }
        }}>싱글플레이 확인</button>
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
    {section && controls && <Settings ctx={controls} section={section} close={()=>setSection(null)}/>}
    {review!==null && review===sessionId && displayState && <Modal title="저장한 모드" onClose={()=>{if(!restoring)setReview(null);}}>
      <SavedReview state={displayState} working={working} restoring={restoring} close={()=>setReview(null)} restore={restore}/>
    </Modal>}
    {helpOpen && game === 'eu4' && <Modal title="EU4 직접 연결" onClose={() => setHelpOpen(false)}><ol className="help-steps"><li>플레이를 누르고 EU4 1.37.5.0 비철인 싱글플레이를 불러오세요. 게임이 준비되면 자동 연결됩니다.</li><li>연결 후 플레이 국가 코드를 확인하세요. 게임을 다시 불러오면 재연결하세요.</li><li>장군과 제독은 일시정지 상태에서 게임 내부의 모집 명령을 실행합니다. 한 번 누르면 한 명을 모집하고 명단과 능력치, 비용을 확인합니다. 나머지 13개 항목은 수치를 직접 변경합니다.</li><li>적용 버튼이나 단축키로 변경합니다. 인력은 천 명, 선원은 한 명 단위이며 정통성과 부패도는 최종값입니다. 화면 표시가 늦으면 현재 값과 적용 알림을 확인하세요.</li></ol></Modal>}
    {helpOpen && game !== 'eu4' && <Modal title="HEXSHIFT 사용법" onClose={() => setHelpOpen(false)}><ol className="help-steps"><li><strong>게임을 먼저 실행하세요.</strong><p>플레이를 누르고 런처에서 싱글플레이 저장 게임을 불러오세요. 게임이 준비되면 자동으로 연결합니다.</p></li><li><strong>값을 선택하고 적용하세요.</strong><p>− / + 또는 숫자 입력으로 변화량을 정하고 ✓를 누르면 한 번 적용합니다.</p></li>{availableCount?<li><strong>이 빌드에서 지원하는 기능을 확인하세요.</strong><p>두카트 등 국가·문화 수치와 전쟁 피로도 초기화를 직접 연결합니다. 저장 게임을 백업하고 일시정지한 뒤 국가 코드를 확인하세요. 재검증 대기 중인 기능은 자동 복원하지 않습니다.</p></li>:<li><strong>지속 효과는 켜짐 / 꺼짐으로 관리하세요.</strong><p>숫자를 수정한 뒤 ✓를 누르면 새 값으로 켭니다. 꺼짐을 누르면 지속 적용을 중지합니다. 모드 저장을 켜면 다음 연결에서 선택해 복원할 수 있습니다.</p></li>}<li><strong>자주 쓰는 기능에 단축키를 지정하세요.</strong><p>단축키 버튼을 누르고 원하는 키 조합을 입력하세요. 게임 창이 활성화된 동안만 동작합니다.</p></li></ol><div className="inline-banner"><Icon name="info" size={16} /><span>게임만 실행하려면 플레이 옆의 화살표에서 모드 없이 실행을 선택하세요.</span></div></Modal>}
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
    <div className="feature-name"><Icon name="bolt" size={15} /><span>{f.label}</span>{f.game === 'eu4' && <small style={{color:'#87bfb7',whiteSpace:'nowrap'}}>{f.kind === 'action' ? (f.id === 'EU4_general' ? '9999 × 4' : '9999 × 3 / 30') : f.id === 'EU4_manpower' ? '천 명' : f.id === 'EU4_sailors' ? '명' : ['EU4_legitimacy','EU4_corrupt'].includes(f.id) ? '최종값' : '증감'}</small>}<button className="feature-info" aria-label={`${f.label} 설명`} title={hint || '게임을 먼저 연결해 주세요.'}><Icon name="info" size={14} /></button></div>
    {held||f.game==='elden'?<div className="feature-controls"><span className="pending-tag" title={hint}>{held?'재검증 대기':'미구현'}</span></div>:<div className="feature-controls">
      {numeric && <div className={`step-input ${invalid ? 'invalid' : ''}`} title={`${f.min} ~ ${f.max} · ${f.step} 단위`}><button aria-label={`${f.label} 감소`} disabled={unavailable || working} onMouseDown={event => event.preventDefault()} onClick={() => void step(-1)}>−</button><input aria-label={`${f.label} 적용값`} aria-invalid={invalid} inputMode="decimal" value={draft} disabled={unavailable || working} onChange={event => { setDraft(event.target.value); setInvalid(false); }} onFocus={() => setEditing(true)} onBlur={() => { setEditing(false); void commit(); }} onKeyDown={event => { if (event.key === 'Enter') { event.preventDefault(); void commit(); } if (event.key === 'ArrowUp' || event.key === 'ArrowDown') { event.preventDefault(); void step(event.key === 'ArrowUp' ? 1 : -1); } if (event.key === 'Escape') { setDraft(formatValue(f.value, f.step)); setInvalid(false); event.currentTarget.blur(); } }} /><button aria-label={`${f.label} 증가`} disabled={unavailable || working} onMouseDown={event => event.preventDefault()} onClick={() => void step(1)}>+</button></div>}
      {f.kind !== 'toggle' && <button className={`apply-button ${f.kind === 'action' ? 'text-apply' : ''}`} aria-label={`${f.label} 적용`} title={disabled ? f.ready ? '요청 처리 중' : '게임 연결 후 적용할 수 있습니다' : '현재 선택한 값 적용'} disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={() => void apply()}>{f.kind === 'action' ? '적용' : <Icon name="check" size={14} />}</button>}
      {(f.kind === 'toggle' || f.kind === 'modifier') && <div className="toggle-segment" aria-label={`${f.label} 상태`}><button aria-pressed={!f.enabled} className={!f.enabled ? 'selected' : ''} disabled={unavailable || !f.ready || (!f.enabled && !(working && f.id === 'A11')) || (working && f.id !== 'A11')} onClick={() => void enable(false)}>꺼짐</button><button aria-pressed={f.enabled} className={f.enabled ? 'selected on' : ''} disabled={disabled || f.enabled} onMouseDown={event => event.preventDefault()} onClick={() => void enable(true)}>켜짐</button></div>}
      <button className={`hotkey-button ${f.hotkey ? 'assigned' : ''}`} title={f.game === 'eu4' ? '클릭하여 단축키 변경 · 한 번 누를 때마다 수치 1회 적용' : `클릭하여 단축키 변경 · ${f.kind === 'number' || f.kind === 'action' ? '꾹 누르면 0.4초 후부터 0.2초 간격으로 반복 적용. 키를 놓으면 추가 반복 중지.' : '한 번 누를 때마다 켜짐 / 꺼짐 전환.'}`} disabled={unavailable || working} onClick={onHotkey}>{unavailable ? f.mode === 'internal' ? '게임 내부' : '연결 준비 중' : f.hotkey?.label || '단축키 지정'}</button>
    </div>}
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
function RecordStatus({video}:{video:Recording}) {
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(id);},[]);
  return <button className="rec-stop" disabled={video.phase!=='recording'} onClick={video.stop} aria-label="녹화 중지 및 저장">
    <i/>{video.phase==='recording'?clockText(now-video.started)+' 중지':'저장 중…'}
  </button>;
}
function SavedReview({state,working,restoring,close,restore}:{
  state:Snapshot;working:boolean;restoring:boolean;close:()=>void;restore:(ids:string[])=>Promise<void>;
}) {
  const rows=savedEffects(state);
  const [skipped,set]=useState<string[]>([]);
  const ids=rows.filter(row=>row.available && !skipped.includes(row.feature.id)).map(row=>row.feature.id);
  return <>
    <p className="modal-description">{state.connected?'현재 국가 '+state.country+'에 복원할 항목을 선택하세요. 이미 켜진 기능은 유지됩니다.':'게임에 연결하면 복원할 항목을 선택할 수 있습니다.'}</p>
    <div className="saved-review">{rows.map(({feature:f,value,available})=>
      <label key={f.id}>
        {state.connected&&<input type="checkbox" checked={ids.includes(f.id)} disabled={!available||working}
          onChange={()=>set(list=>list.includes(f.id)?list.filter(v=>v!==f.id):list.concat(f.id))}/>}
        <span>{f.label}</span><b>{f.enabled?'적용 중':f.kind==='toggle'?'켜짐':formatValue(value,f.step)}</b>
      </label>)}
    </div>
    <div className="review-actions">
      <button className="fine-button" disabled={restoring} onClick={close}>{state.connected?'건너뛰기':'닫기'}</button>
      {state.connected && <button className="fine-button primary" disabled={working||!ids.length} onClick={()=>void restore(ids)}>
        {restoring?'적용 중…':ids.length+'개 복원'}</button>}
    </div>
  </>;
}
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
