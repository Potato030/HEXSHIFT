import {useEffect, useRef, useState, type ReactNode} from 'react';
import {Icon, type IconName} from './Icon';
import {clockText, pathFor, sections, titleFor, type Context, type Section} from './controlModel';
import type {DesktopOptions} from '../shared/types';

export function SwitchRow({title, detail, value, on, disabled=false}: {
  title:string; detail?:string; value:boolean; on:(value:boolean)=>void; disabled?:boolean;
}) {
  return <div className="pref-line">
    <div><strong>{title}</strong>{detail && <p>{detail}</p>}</div>
    <button type="button" className="binary-choice" role="switch" aria-label={title} aria-checked={value}
      disabled={disabled} onClick={()=>on(!value)}><span>꺼짐</span><span>켜짐</span></button>
  </div>;
}

export function SettingLine({label,detail,children}:{label:string;detail?:string;children:ReactNode}) {
  return <div className="pref-line"><div><strong>{label}</strong>{detail && <p>{detail}</p>}</div>{children}</div>;
}

export function MenuAction({icon,title,detail,on,disabled,arrow}:{
  icon:IconName; title:string; detail?:string; on:()=>void; disabled?:boolean; arrow?:boolean;
}) {
  return <button type="button" role="menuitem" disabled={disabled} className="menu-action" onClick={on}>
    <Icon name={icon} size={17}/><span>{title}{detail && <small>{detail}</small>}</span>{arrow && <Icon name="arrow" size={14}/>}
  </button>;
}

export function PositionPicker({ctx}:{ctx:Context}) {
  return <div className="choice-group" role="group" aria-label="알림 위치">
    {(['top','center','bottom'] as const).map((key,i)=><button key={key} aria-pressed={ctx.options.position===key}
      onClick={()=>ctx.change({position:key})}>{['상단','중앙','하단'][i]}</button>)}
  </div>;
}

export function GameDisplay({ctx}:{ctx:Context}) {
  const {game,options:o,toggleList}=ctx;
  return <>
    <SwitchRow title="단축키 표시" detail="숨겨도 지정한 키는 계속 작동합니다." value={!o.hiddenKeys.includes(game)} on={()=>toggleList('hiddenKeys')}/>
    <SwitchRow title="게임 배경 표시" value={!o.hiddenArt.includes(game)} on={()=>toggleList('hiddenArt')}/>
    <SwitchRow title="사이드바에서 숨기기" detail="라이브러리에서는 계속 선택할 수 있습니다." value={o.hiddenGames.includes(game)} on={()=>toggleList('hiddenGames')}/>
  </>;
}

export function GameKeys({ctx}:{ctx:Context}) {
  const {game,state,run,working}=ctx;
  return <SwitchRow title="이 게임의 단축키" detail={state?.settings.hotkeys?'선택한 게임에만 적용합니다.':'전체 단축키가 꺼져 있습니다.'}
    disabled={!state||working||game==='elden'} value={!!state?.settings.gameHotkeys && game!=='elden'}
    on={enabled=>void run('setGameHotkeys',{game,enabled})}/>;
}

export function SourcePanel({ctx}:{ctx:Context}) {
  const {state,game,working,pick,info}=ctx;
  const [drag,setDrag]=useState(false);
  const disabled=!state||working||!!state.connected||!!state.processRunning||!!ctx.progress;
  if(game==='elden')return <div className="source-panel">
    <div className="source-title"><Icon name="screen"/><strong>{info?.installed?'Steam · 설치됨':'Steam · 미설치'}</strong></div>
    <p>치트 미구현 · Steam에서 게임만 실행할 수 있습니다.</p>
  </div>;
  return <div className="source-panel">
    <div className="source-title"><Icon name="screen"/><strong>{ctx.source==='local'?'직접 등록':info?.installed?'Steam · 설치됨':'게임 실행 파일'}</strong>{info?.installed && <Icon name="check" size={16}/>}</div>
    <p className="local-path">{ctx.source==='local'?ctx.options.customFiles[game]:info?.installed&&ctx.options.customFiles[game]?'Steam 라이브러리에서 실행합니다.':pathFor(state)||'등록된 실행 파일이 없습니다.'}</p>
    <button className={'drop-path'+(drag?' hovering':'')} disabled={disabled}
      onDragOver={e=>{e.preventDefault();if(!disabled)setDrag(true);}} onDragLeave={()=>setDrag(false)}
      onDrop={e=>{e.preventDefault();setDrag(false);if(!disabled && e.dataTransfer.files.length===1)pick(e.dataTransfer.files[0]);}}
      onClick={()=>pick()}><Icon name="folder"/>실행 파일 선택</button>
    <p>{state?.processRunning?'경로를 변경하려면 먼저 게임을 종료하세요.':game+'.exe 파일을 여기에 끌어 놓아도 됩니다.'}</p>
  </div>;
}

function Sessions({ctx}:{ctx:Context}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const id=setInterval(()=>tick(Date.now()),1000);return ()=>clearInterval(id);},[]);
  return <>
    <SettingLine label="이번 실행의 연결 기록" detail="최근 20건을 표시합니다. 앱을 종료하면 기록이 사라집니다.">
      <button className="fine-button" disabled={!ctx.sessions.some(v=>v.end)} onClick={ctx.clearSessions}>완료 기록 지우기</button>
    </SettingLine>
    {!ctx.sessions.length && <p className="empty-pref">아직 연결한 게임이 없습니다.</p>}
    {ctx.sessions.map(s=><SettingLine key={s.start} label={titleFor(s.game)} detail={new Date(s.start).toLocaleString('ko-KR')}>
      <b>{s.end?'':'연결 중 · '}{clockText((s.end??now)-s.start)}</b>
    </SettingLine>)}
  </>;
}

function Volume({ctx}:{ctx:Context}) {
  const [draft,set]=useState(ctx.options.volume);
  useEffect(()=>set(ctx.options.volume),[ctx.options.volume]);
  return <div className="volume-control">
    <input type="range" aria-label="효과음 볼륨" min={0} max={100} value={draft} disabled={!ctx.state?.settings.sound}
      onChange={e=>set(e.target.valueAsNumber)} onPointerUp={e=>ctx.change({volume:e.currentTarget.valueAsNumber})}
      onKeyUp={e=>ctx.change({volume:e.currentTarget.valueAsNumber})} onBlur={()=>{if(draft!==ctx.options.volume)ctx.change({volume:draft});}}/>
    <output>{draft}%</output>
  </div>;
}

export function UpdateBlock({ctx}:{ctx:Context}){
  const update=ctx.update;
  return <section className="update-info" aria-live="polite">
    <div><strong>설치 버전 {update?.current||'…'}{update?.latest && '  ·  최신 버전 '+update.latest}</strong>
      <p>{update?.description || '버전 정보를 확인하고 있습니다.'}</p></div>
    <button className="fine-button" disabled={!update||['disabled','checking','downloading','ready','available'].includes(update.status)}
      onClick={ctx.check}>{update?.status==='checking'?'확인 중…':'업데이트 확인'}</button>
  </section>;
}

export function Settings({ctx,section,close}:{ctx:Context;section:Section;close:()=>void}){
  const {options:o,change,state,run,working,game}=ctx;
  const ref=useRef<HTMLDivElement>(null);
  const content=useRef<HTMLDivElement>(null);
  const disabled=!state || working;
  const flag=(key:'minimizeOnClose'|'alwaysOnTop'|'startInLibrary'|'reduceMotion'|'contrast'|'largeText',title:string,detail?:string)=>
    <SwitchRow title={title} detail={detail} value={o[key]} on={value=>change({[key]:value})}/>;
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;ref.current?.focus();
    return ()=>previous?.focus();
  },[]);
  useEffect(()=>{content.current?.scrollTo(0,0);},[section]);
  return <div className="settings-screen" role="dialog" aria-label="설정" aria-modal="true" tabIndex={-1} ref={ref}
    onKeyDown={e=>{
      if(e.key!=='Tab')return;
      const el=ref.current!.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled),select:not(:disabled)');
      const first=el[0], last=el[el.length-1];
      if(e.shiftKey&&(document.activeElement===first||document.activeElement===ref.current)){e.preventDefault();last.focus();}
      if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }}>
    <aside className="settings-rail">
      <nav aria-label="설정 분류">{sections.map(([id,label,icon])=><button key={id} aria-current={section===id?'page':undefined}
        onClick={()=>ctx.open(id)}><Icon name={icon}/>{label}</button>)}</nav>
      <div className="settings-foot"><button className="fine-button" disabled={!ctx.update || ['checking','downloading','ready','disabled','available'].includes(ctx.update.status)}
        onClick={()=>{ctx.open('general');ctx.check();}}>업데이트 확인</button><span>v{ctx.update?.current}</span></div>
    </aside>
    <div className="pref-scroll" ref={content}><div className="pref-content">
      <div className="settings-heading"><div><small>설정 <Icon name="arrow" size={12}/></small>
        <h1>{sections.find(([key])=>key===section)?.[1]}</h1></div></div>
      {section==='general' && <>
        {flag('minimizeOnClose','닫을 때 작업 표시줄로 최소화','창의 ×를 누르면 최소화합니다. 업데이트 설치 대기 중에는 종료합니다.')}
        {flag('alwaysOnTop','항상 위에 표시','다른 창 위에 HEXSHIFT를 유지합니다.')}
        {flag('startInLibrary','라이브러리에서 시작','다음에 앱을 열면 게임 목록을 먼저 보여 줍니다.')}
        {!ctx.plain&&<SwitchRow title="오프라인 싱글플레이 확인" detail="해제하면 현재 게임 연결과 저장한 싱글플레이 확인을 취소합니다." value={game!=='elden'&&(!!state?.offline||o.rememberSolo.includes(game))} disabled={disabled||game==='elden'}
          on={offline=>{if(!offline)change({rememberSolo:o.rememberSolo.filter(id=>id!==game)});void run('setPreferences',{offline});}}/>}
        <UpdateBlock ctx={ctx}/>
        <SettingLine label="HEXSHIFT 종료" detail="연결을 정리하고 앱을 완전히 종료합니다."><button className="fine-button" disabled={working} onClick={()=>void window.hexshift.windowAction('quit').catch(ctx.report)}>앱 종료</button></SettingLine>
      </>}
      {section==='custom' && <>
        <SwitchRow title="전체 단축키 사용" detail="연결한 게임이 활성화된 동안에만 작동합니다. 게임별 설정보다 우선합니다." disabled={disabled}
          value={!!state?.settings.hotkeys} on={hotkeys=>void run('setPreferences',{hotkeys})}/>
        <SwitchRow title="효과음" detail="기능 적용 결과를 소리로 알려줍니다." value={!!state?.settings.sound}
          disabled={disabled} on={sound=>void run('setPreferences',{sound})}/>
        <SettingLine label="효과음 볼륨"><Volume ctx={ctx}/></SettingLine>
        <SettingLine label="테마" detail="강조 색상을 선택하세요."><div className="theme-choices">
          {(['mint','violet','blue','amber'] as DesktopOptions['theme'][]).map((theme,i)=><button key={theme} aria-label={['민트','보라','파랑','주황'][i]}
            className={'tone-'+theme} aria-pressed={o.theme===theme} onClick={()=>change({theme})}>{o.theme===theme&&<Icon name="check" size={16}/>}</button>)}
        </div></SettingLine>
      </>}
      {section==='game' && (ctx.plain?<><p className="pref-game">{ctx.plain.title}</p>
        <SwitchRow title="게임 배경 표시" value={!o.hiddenArt.includes(ctx.plain.id)} on={()=>ctx.toggleList('hiddenArt')}/>
        <SwitchRow title="사이드바에서 숨기기" detail="라이브러리에서는 계속 선택할 수 있습니다." value={o.hiddenGames.includes(ctx.plain.id)} on={()=>ctx.toggleList('hiddenGames')}/>
        <SettingLine label="게임 출처" detail={ctx.plain.source}><b>치트 미구현</b></SettingLine>
      </>:<><p className="pref-game">{titleFor(game)}</p><GameDisplay ctx={ctx}/><GameKeys ctx={ctx}/>
        <div className="settings-path"><SourcePanel ctx={ctx}/></div></>)}
      {section==='sessions'&&<Sessions ctx={ctx}/>}
      {section==='access' && <>
        {flag('contrast','대비 높이기','배경을 어둡게 하고 글자와 구분선을 선명하게 표시합니다.')}
        {flag('largeText','큰 글자','기능 이름과 메뉴, 설명 글자를 크게 표시합니다.')}
        {flag('reduceMotion','움직임 줄이기','메뉴가 열리고 닫힐 때 화면 전환 효과를 줄입니다.')}
      </>}
      {section==='alerts' && <>
        <SwitchRow title="게임 위 알림" detail="전체 화면 모드에서는 알림이 가려질 수 있습니다." value={!!state?.settings.toasts}
          disabled={disabled} on={toasts=>void run('setPreferences',{toasts})}/>
        <SettingLine label="알림 위치" detail="마우스 포인터가 있는 화면의 오른쪽에 표시합니다."><PositionPicker ctx={ctx}/></SettingLine>
        <SettingLine label="표시 시간"><select aria-label="알림 표시 시간" value={o.duration} onChange={e=>change({duration:Number(e.target.value)})}>
          {[2,4,6,8].map(n=><option key={n} value={n}>{n}초</option>)}</select></SettingLine>
        <SettingLine label="미리보기" detail="소리 없이 테스트 알림을 표시합니다."><button className="fine-button"
          onClick={()=>void window.hexshift.previewNotice().catch(ctx.report)}>테스트 알림</button></SettingLine>
        <SettingLine label="최근 알림" detail="이번 실행에서 받은 알림만 표시합니다."><button className="fine-button" disabled={!ctx.events.length} onClick={ctx.clearEvents}>지우기</button></SettingLine>
        {ctx.events.map((v,i)=><SettingLine key={i} label={v.heading} detail={v.message}><time>{new Date(v.time).toLocaleTimeString('ko-KR')}</time></SettingLine>)}
      </>}
    </div></div>
    <div className="modal-heading settings-close"><button type="button" className="icon-button" onClick={close} aria-label="설정 닫기"><Icon name="close" size={17}/></button></div>
  </div>;
}
