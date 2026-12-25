import {Star} from './Library';
import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Icon, type IconName} from './Icon';
import {games} from './model';
import {GameDisplay, GameKeys, MenuAction, PositionPicker, SourcePanel, SwitchRow, UpdateBlock} from './Settings';
import {type Context,type Menu,type Group,titleFor,pathFor,savedEffects} from './controlModel';
import type {Recording} from './useRecording';

export function GameFacts({ctx}:{ctx:Context}) {
  const {info,game,state}=ctx;
  const genres=games.find(item=>item.id===game)?.genres?.join(', ')||'-';
  const minutes=info?.minutes;
  const played=info?.lastPlayed?new Date(info.lastPlayed*1000):null;
  const source=ctx.source==='local'?'직접 등록':info?.installed?'Steam':pathFor(state)?'직접 등록':'-';
  return <dl className="game-facts" aria-label="게임 정보">
    <div><dt>설치 출처</dt><dd title={source}>{source==='Steam'&&<svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
      <circle cx="16" cy="8" r="5.4"/><circle cx="16" cy="8" r="2.5"/><circle cx="8" cy="17" r="3.9"/><path d="M1 13l7 3.7m1-3.5 2.6-6m.2 10L17 13"/></svg>}{source}</dd></div>
    <div><dt>플레이 시간</dt><dd title={minutes==null?'Steam 기록 없음':minutes.toLocaleString('ko-KR')+'분'}>{minutes==null?'-':minutes<60?minutes+'분':Number((minutes/60).toFixed(1)).toLocaleString('ko-KR')+'시간'}</dd></div>
    <div><dt>마지막 플레이</dt><dd title={played?.toLocaleString('ko-KR')||'기록 없음'}>{played?.toLocaleDateString('ko-KR',{year:'numeric',month:'numeric',day:'numeric'})||'-'}</dd></div>
    <div><dt>장르</dt><dd title={genres}>{genres}</dd></div>
  </dl>;
}

function ResetItems({ctx}:{ctx:Context}){
  const {state,game,working,run}=ctx;
  const [confirm,set]=useState<'hotkeys'|'values'|'pins'|null>(null);
  const labels={hotkeys:'단축키 초기화',values:'모드 값 초기화',pins:'고정 모두 해제'};
  if(confirm) return <div className="reset-confirm">
    <strong>{labels[confirm]}</strong>
    <p>{titleFor(game)}의 {confirm==='pins'?'고정을 모두 해제합니다.':confirm==='values'?'입력값과 저장한 지속 효과를 초기화합니다. 게임 세이브는 바뀌지 않습니다.':'단축키를 기본값으로 되돌립니다.'}</p>
    <div><button className="fine-button" disabled={working} onClick={()=>set(null)}>취소</button>
      <button className="fine-button danger" disabled={working||state?.connected} onClick={async()=>{
        if(await run('resetGameSettings',{game,section:confirm}))set(null);
      }}>확인</button></div>
  </div>;
  return <>{(['hotkeys','values','pins'] as const).map(key=><MenuAction key={key} icon={key==='pins'?'pin':'reset'} title={labels[key]}
    disabled={!state||working||state.connected||(key==='pins'?!state.features.some(f=>f.game===game&&f.pinned):game==='elden')} on={()=>set(key)}/>)}
    {state?.connected&&<p className="fly-note">초기화하려면 연결을 해제하세요.</p>}</>;
}

const groups: [Group,IconName,string][]=[
  ['source','screen','게임 출처'], ['display','eye','디스플레이 옵션'], ['mods','sliders','모드 옵션'],
  ['alerts','bell','알림 옵션'], ['version','info','버전 정보']
];

function QuickSettings({ctx}:{ctx:Context}) {
  const {game,state,options:o,toggleList}=ctx;
  const [sub,setSub]=useState<Group|null>(null);
  const timer=useRef<ReturnType<typeof setTimeout>|null>(null);
  function cancel(){if(timer.current)clearTimeout(timer.current);}
  useEffect(()=>cancel,[]);
  return <div className="quick-wrap" onKeyDown={e=>{
    if((e.key==='ArrowLeft'||e.key==='Escape')&&sub){e.preventDefault();e.stopPropagation();cancel();setSub(null);}
  }}>
    {groups.map(([id,icon,label])=><button key={id} type="button" className="menu-action" role="menuitem" aria-expanded={sub===id}
      onMouseEnter={()=>{cancel();timer.current=setTimeout(()=>setSub(id),155);}} onMouseLeave={cancel}
      onKeyDown={e=>{if(e.key==='ArrowRight'){e.preventDefault();setSub(id);}}} onClick={()=>{cancel();setSub(id);}}>
      <Icon name={icon} size={17}/><span>{label}</span>{id==='source' && ctx.info?.installed && <small>STEAM</small>}<Icon name="arrow" size={14}/>
    </button>)}
    <div className="fly-divider"/>
    <MenuAction icon="settings" title="전체 설정" on={()=>ctx.open('general')}/>
    {sub && <div className="menu-surface sub-fly" key={sub} onMouseEnter={cancel}>
      <div className="fly-heading">{groups.find(g=>g[0]===sub)?.[2]}</div>
      {sub==='source' && <SourcePanel ctx={ctx}/>}
      {sub==='display' && <GameDisplay ctx={ctx}/>}
      {sub==='mods' && <><GameKeys ctx={ctx}/><ResetItems ctx={ctx}/></>}
      {sub==='alerts' && <>
        <SwitchRow title="이 게임의 알림" detail={state?.settings.toasts?'게임 위에 결과를 표시합니다.':'전체 알림이 꺼져 있습니다.'}
          value={!o.mutedToasts.includes(game)} on={()=>toggleList('mutedToasts')}/>
        <div className="fly-heading">알림 위치</div><PositionPicker ctx={ctx}/>
        <MenuAction title="알림 설정" icon="bell" on={()=>ctx.open('alerts')}/>
      </>}
      {sub==='version'&&<UpdateBlock ctx={ctx}/>}
    </div>}
  </div>;
}

export function GameToolbar({ctx,review,video}:{ctx:Context;review:()=>void;video:Recording}){
  const {game,state,working,run}=ctx;
  const [menu,set]=useState<Menu|null>(null);
  const ref=useRef<HTMLDivElement>(null);
  const [remove,setRemove]=useState(false);
  const modes=state?.settings.savedModes;
  const count=savedEffects(state).length;
  const supported=!!state?.features.some(f=>f.game===game&&f.mode==='external'&&f.status!=='experimental-validation-hold'&&['modifier','toggle'].includes(f.kind));
  function close(){set(null);setRemove(false);}
  function toggle(which:Menu){set(which===menu?null:which);setRemove(false);}
  useEffect(()=>{
    if (!menu) return;
    const dismiss=(e:Event)=>{if(!ref.current?.contains(e.target as Node))close();};
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'){
      ref.current?.querySelector<HTMLButtonElement>('[data-trigger][aria-expanded=true]')?.focus();close();
    }};
    document.addEventListener('pointerdown',dismiss);document.addEventListener('focusin',dismiss);document.addEventListener('keydown',key);
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('focusin',dismiss);document.removeEventListener('keydown',key);};
  },[menu]);
  const pop=(id:Menu, label:string, body:ReactNode)=>menu===id?<div role="menu" aria-label={label} className={'menu-surface game-pop pop-'+id}>{body}</div>:null;
  const go=(fn:()=>void)=>()=>{close();fn();};
  const menuCtx={...ctx,open:(section:Parameters<Context['open']>[0])=>{close();ctx.open(section);},pick:(file?:File)=>{close();ctx.pick(file);}};
  const trigger=(id:Menu,label:string)=>({'data-trigger':id,'data-tip':label,'aria-label':label,'aria-expanded':menu===id,'aria-haspopup':'menu' as const,onClick:()=>toggle(id)});
  return <div ref={ref} className="game-actions toolbar">
    <div className="favorite-alert">
      <Star on={ctx.options.favorites.includes(game)} title={titleFor(game)} toggle={go(()=>ctx.toggleList('favorites'))}/>
      <button className="game-bell" aria-label="이 게임의 알림" aria-pressed={!ctx.options.mutedToasts.includes(game)}
        title={ctx.options.mutedToasts.includes(game)?'이 게임 알림 켜기':'이 게임 알림 끄기'}
        onClick={go(()=>ctx.toggleList('mutedToasts'))}><Icon name="bell" size={18}/></button>
    </div>
    <div className="action-anchor">
      <button className="action-circle help-action" {...trigger('gameHelp','도움말 메뉴')}><span className="help-mark">?</span><span className="help-text">도움말</span></button>
      {pop('gameHelp','게임 도움말',<>
        <div className="fly-heading">{titleFor(game)}</div>
        <MenuAction icon="book" title="사용법" on={go(ctx.help)}/>
        <MenuAction icon="folder" title="설치 정보" on={go(()=>ctx.open('game'))}/>
        <MenuAction icon="info" title="연결 문제 해결" on={go(()=>ctx.open('game'))}/>
        {game==='eu5'&&!state?.eu5Profile?.resourceIds&&<MenuAction icon="download" title="현재 연결 진단 저장" disabled={!state?.connected||working} on={go(()=>void run('diagnostics'))}/>}
        <div className="fly-divider"/><MenuAction icon="settings" title="전체 설정" on={go(()=>ctx.open('general'))}/>
      </>)}
    </div>
    <div className="action-anchor">
      <button className="action-circle" {...trigger('options','게임 설정')}><Icon name="more" size={18}/></button>
      {pop('options','게임 설정',<QuickSettings ctx={menuCtx}/>)}
    </div>
    <div className="action-anchor">
      <button className={'action-circle'+(video.phase==='recording'?' recording':'')} {...trigger('camera','게임 녹화')}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="1" y="4" width="16" height="16" rx="3"/><path d="M16 9 21 6q2-1 2 1v10q0 2-2 1l-5-3z"/></svg>
      </button>
      {pop('camera','게임 화면 녹화',<>
        <div className="fly-heading">게임 화면 녹화</div>
        {video.phase==='idle'?<>
          <p className="fly-note">{state?.processRunning?'게임 창과 저장 위치를 선택하세요.':'녹화하려면 먼저 게임을 실행하세요.'} 선택한 창만 무음 WebM 영상으로 저장합니다.</p>
          <MenuAction icon="screen" title="녹화할 창 선택" disabled={!state?.processRunning} on={go(()=>void video.start())}/>
        </>:<MenuAction icon="download" title={video.phase==='recording'?'녹화 중지 및 저장':video.phase==='saving'?'저장 중…':'창 선택 중…'} disabled={video.phase!=='recording'} on={go(video.stop)}/>}
      </>)}
    </div>
    <div className="action-anchor">
      <button className="save-pill" {...trigger('save','모드 저장')} data-enabled={supported&&modes!=null}>
        <span className="mode-thumb"><i><Icon name="bolt" size={12}/></i></span>모드 저장
        <small>{state?.eu5Profile?.resourceIds?'대기':supported&&modes!=null?'ON':'로컬'}</small>
      </button>
      {pop('save','모드 저장',<>
        <div className="fly-heading">모드 저장 · 이 PC</div>
        {!supported?<p className="fly-note">{game==='elden'?'아직 연결을 지원하지 않습니다.':state?.eu5Profile?.resourceIds?'이 빌드는 지속 기능을 재검증하고 있습니다. 이전에 저장한 값은 유지하며 자동으로 적용하지 않습니다.':'현재 게임은 일회성 기능만 지원합니다. 입력값, 단축키와 고정 목록은 자동으로 유지됩니다.'}</p>:
          remove?<div className="reset-confirm"><strong>모드 저장을 끌까요?</strong><p>저장한 지속 효과 목록을 지웁니다. 현재 적용 중인 효과는 그대로 유지합니다.</p>
            <div><button className="fine-button" onClick={()=>setRemove(false)}>취소</button><button className="fine-button danger" disabled={working} onClick={async()=>{if(await run('setModeSave',{game,enabled:false}))setRemove(false);}}>끄기</button></div></div>:
          <><SwitchRow title="지속 기능 기억" value={modes!=null} disabled={working} on={enabled=>{
            if(!enabled && count>0){setRemove(true);return;}void run('setModeSave',{game,enabled});
          }}/>
          <p className="fly-note">켠 기능과 적용값을 이 PC에 저장합니다. 다음 연결에서 확인 후 복원하며 일회성 작업은 반복하지 않습니다.</p>
          {modes!=null&&<MenuAction icon="reset" title={'저장한 기능 '+count+'개'} detail="저장 목록 확인 및 복원" disabled={!count||working} on={go(review)}/>}</>}
      </>)}
    </div>
  </div>;
}
