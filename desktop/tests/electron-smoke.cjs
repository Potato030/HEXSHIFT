// Hidden integration fixture: never discovers or opens a game process.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs');const path=require('node:path');const {pathToFileURL}=require('node:url');
// On release builds exercise the exact ASAR, unpacked assets and native binaries we ship.
const desktop=path.resolve(__dirname,'..');
const version=process.env.RELEASE_VERSION;
if(version && version!==require('../package.json').version) throw Error('Incorrect release test version');
const resources=version && path.join(desktop,'release','HEXSHIFT-'+version,'resources');
const root=resources ? path.join(resources,'app.asar') : desktop;
const engineRoot=resources ? path.join(resources,'bin') : path.resolve(desktop,'../build/desktop');
const assetsRoot=resources ? path.join(resources,'app.asar.unpacked','assets') : path.join(engineRoot,'resources');
const fromApp=name=>require(path.join(root,name));
const {createPreferences}=fromApp('electron/preferences.cjs');
const {validateRequest}=fromApp('electron/protocol.cjs');
const {EngineClient}=fromApp('electron/engine-client.cjs');
const {execFile}=require('node:child_process');const {promisify}=require('node:util');
const output=path.join(desktop,'test-output','electron-'+Date.now());fs.mkdirSync(output,{recursive:true});
app.setPath('userData',path.join(output,'chromium'));
let window,engine;const errors=[];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const games = fromApp('shared/catalog.generated.json').games;
async function saveScreen(name) {
  // A hidden Chromium window may still hold the frame from the previous view.
  await window.webContents.executeJavaScript("document.getAnimations().forEach(a=>{if(Number.isFinite(a.effect?.getComputedTiming().endTime))a.finish();})");
  await window.webContents.capturePage();
  await pause(180);
  const shot = await window.webContents.capturePage();
  fs.writeFileSync(path.join(output, name + '.png'), shot.toPNG());
}
async function checkArtwork(game) {
  const base = pathToFileURL(path.join(assetsRoot, 'games', game + '-')).href;
  await window.webContents.executeJavaScript(`(async () => {
    const base = ${JSON.stringify(base)};
    const hero = getComputedStyle(document.querySelector('.main-content'), '::before');
    const image = new Image();
    image.src = base + 'hero.jpg';
    if (hero.display === 'none' || !hero.backgroundImage.includes(image.src))
      throw Error('Game background missing: ' + image.src);
    const cover = document.querySelector('.game-cover');
    const icon = document.querySelector('.selected-game img');
    if (cover.src !== base + 'cover.jpg' || icon.src !== base + 'icon.jpg')
      throw Error('Wrong game cover or icon: ' + base);
    await Promise.all([image, cover, icon].map(item => item.decode()));
  })()`);
  await saveScreen(game);
}
app.whenReady().then(async()=>{
  engine=new EngineClient(path.join(engineRoot,'HEXSHIFT.Engine.exe'),['--root',engineRoot,'--data',path.join(output,'data'),'--no-process-access'],{cwd:engineRoot});
  let projected=null;
  const restored=[],detached=[],gameWrites=[];
  const preferences=createPreferences(path.join(output,'data'));
  let selectionGate, pinGate;
  ipcMain.handle('engine:request',async(_e,method,params)=>{
    validateRequest(method,params);
    if(['apply','setEnabled','restoreSavedMode'].includes(method))gameWrites.push({method,...params});
    if(method==='selectGame'&&selectionGate)await selectionGate;
    if(method==='setPinned'&&pinGate)await pinGate;
    if(method==='setTarget' && projected?.connected){
      const choice=projected.features.find(f=>f.game===params.game && f.id===params.id);
      if(!choice?.targets?.[params.index]||(choice.kind==='modifier'&&choice.enabled))throw Error('Unexpected feature target');
      choice.targetIndex=params.index;
      return engine.stamp(projected);
    }
    if((method==='setEnabled'||method==='setValue') && projected?.connected){
      const row=projected.features.find(f=>f.game===projected.game && f.id===params.id);
      if(row?.kind!=='modifier'||(method==='setEnabled'&&!row.ready))throw Error('Unexpected modifier request: '+params.id);
      if(method==='setValue'){
        if(row.enabled)throw Error('Active modifier received a separate draft change');
        row.value=params.value;
      }else{
        if(params.value!==undefined){
          if(!row.enabled||!params.enabled||params.game!==projected.game||params.processId!==projected.processId||
             params.country!==(projected.country??'')||params.targetIndex!==(row.targetIndex??0))
            throw Error('Update outside the active modifier session: '+params.id);
          row.value=params.value;
        }
        row.enabled=params.enabled;
        row.current=row.enabled?row.value:null;
      }
      return engine.stamp(projected);
    }
    if(method==='disconnect' && projected?.connected){
      detached.push(projected.processId);
      projected={...projected,connected:false,country:'',features:projected.features.map(f=>({...f,ready:false,enabled:false}))};
      observed=projected;
      window.webContents.send('engine:event',{event:'state',data:engine.stamp(projected)});
      return projected;
    }
    if(method==='restoreSavedMode'){
      if(!projected || params.processId!==projected.processId || params.country!==projected.country ||
         !['A10','A11','A12'].includes(params.id)) throw Error('Unexpected restore request');
      restored.push(params.id);
      projected.features.find(f=>f.id===params.id).enabled=true;
      return projected;
    }
    return engine.request(method,params);
  });
  ipcMain.handle('preferences:get',()=>preferences.get());
  ipcMain.handle('preferences:patch',(_e,delta)=>preferences.patch(delta));
  ipcMain.handle('preferences:preview',()=>{});
  // Encrypted import and export use real fixture keys in mode-smoke.cjs.
  ipcMain.handle('modes:list',()=>({presets:[],invalid:0}));
  const {library:catalog}=fromApp('electron/game-catalog.cjs');
  const cache=process.env.HEXSHIFT_PREVIEW_LOCAL_ART==='1'?await fromApp('electron/game-info.cjs').libraryInfo():null;
  const extra=Object.entries(catalog).map(([id,[title,initials,genres]],i)=>{
    const image=cache?.extra.find(row=>row.id==='steam_'+id);
    return {id:'steam_'+id,title,initials,genres,installed:!['949230','3551340'].includes(id),minutes:null,lastPlayed:1737800000-i*100,
      header:image?.header,cover:image?.cover,hero:image?.hero};
  });
  extra.push({id:'ms_jigsaw',title:'Microsoft Jigsaw',initials:'MJ',genres:'퍼즐',source:'Microsoft Store',installed:true,minutes:null,lastPlayed:null});
  extra.push({id:'bsg_eft',title:'Escape from Tarkov',initials:'EFT',genres:'슈팅, 생존',source:'Battlestate Games',installed:true,minutes:null,lastPlayed:null});
  let eu5Compatible=true,buildProfile;
  const additionalGames=Object.fromEntries(Object.keys(games).map(id=>[id,{
    installed:true,minutes:null,lastPlayed:null,art:cache?.games[id]?.art
  }]));
  ipcMain.handle('game:library',()=>({games:{
    ...additionalGames,
    eu5:{installed:true,compatible:eu5Compatible,profile:buildProfile,minutes:630,lastPlayed:1737985200},
    eu4:{installed:true,minutes:null,lastPlayed:1737913200},
    elden:{installed:false,minutes:null,lastPlayed:null}
  },extra}));
  const launched=[],attempts=[],bareGames=[],stores=[];
  let time=1,observed=null;
  const play=fromApp('electron/play-session.cjs').createPlaySession({
    state:()=>observed,now:()=>time,
    checkProcess:async()=>({...observed}),
    prepareLaunch:async(id,source)=>async()=>{launched.push([id,source]);},
    request:async(method,params)=>{
      if(method==='setPreferences'){
        if(!observed?.processRunning || params.offline!==true)throw Error('Unexpected Play preparation');
        const session=await engine.request(method,params);
        return observed=projected={...observed,offline:session.offline};
      }
      if(method!=='connectWhenReady')throw Error('Unexpected automatic action');
      attempts.push(params);
      if(attempts.length===1)return {waiting:true};
      observed=projected={...observed,connected:true,processRunning:true,
        country:['eu4','eu5'].includes(params.game)?'KOR':'',status:'치트 준비 중'};
      window.webContents.send('engine:event',{event:'state',data:engine.stamp(observed)});
      return observed;
    },
    notice:message=>errors.push(message),
    progress:data=>window.webContents.send('engine:event',{event:'play',data})
  });
  ipcMain.handle('game:play',async(_e,id,source,auto)=>{
    observed=projected||await engine.request('snapshot');
    return play.start(id,source,auto);
  });
  ipcMain.handle('game:cancel-play',()=>play.cancel());
  ipcMain.handle('game:play-status',()=>play.status());
  const runningExtras=new Set();
  ipcMain.handle('game:play-extra',(_e,id)=>{bareGames.push(id);runningExtras.add(id);return 'running';});
  ipcMain.handle('game:extra-status',(_e,id)=>runningExtras.has(id)?'running':'idle');
  ipcMain.handle('game:store',(_e,id,store)=>{stores.push([id,store]);});
  const status={current:fromApp('package.json').version,latest:null,status:'idle',description:'확인 대기'};
  ipcMain.handle('update:status',()=>status);
  ipcMain.handle('update:check',()=>({...status,description:'확인 완료'}));
  const decisions=[];
  const nextVersion=status.current.replace(/\d+$/,part=>String(Number(part)+1));
  ipcMain.handle('update:respond',(_event,id,accept)=>{
    decisions.push([id,accept]);
    const next=accept ? {...status,latest:nextVersion,status:'downloading',offerId:id,received:43500000,
      total:145000000,percent:30,description:'업데이트 다운로드 중'} : status;
    window.webContents.send('engine:event',{event:'update',data:next});
    return next;
  });
  ipcMain.handle('assets:root',()=>pathToFileURL(assetsRoot+path.sep).href);
  ipcMain.handle('window:action',()=>{});ipcMain.handle('game:pick-path',()=>null);const tools=[];
  ipcMain.handle('game:tool',(_e,id,tool)=>{tools.push([id,tool]);});
  window=new BrowserWindow({show:false,width:1440,height:900,titleBarStyle:'hidden',titleBarOverlay:{color:'#11171b',symbolColor:'#cbd3d9',height:40},webPreferences:{preload:path.join(root,'electron/preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}});
  engine.on('event',message=>{if(!window.isDestroyed() && !projected)window.webContents.send('engine:event',message);});
  window.webContents.on('console-message',event=>{
    if(event.level==='error'||event.level===3){errors.push(event.message);console.error(event.message);}
  });
  window.webContents.on('render-process-gone',(_e,details)=>errors.push(JSON.stringify(details)));
  // Exercise the local bundle with the test session offline, including its first font load.
  window.webContents.session.enableNetworkEmulation({offline:true});
  try{
    await window.loadFile(path.join(root,'dist/index.html'));await pause(500);
    await window.webContents.executeJavaScript(`(async()=>{
      const firstLabel=()=>document.querySelector('[data-feature=A1] .feature-name > span');
      for(let i=0;i<60&&!firstLabel();i++)await new Promise(resolve=>setTimeout(resolve,50));
      const label=firstLabel();
      if(!label)throw Error('Missing Korean feature label');
      const style=getComputedStyle(label),family='HEXSHIFT Feature';
      const font=style.fontWeight+' '+style.fontSize+' "'+family+'"';
      await document.fonts.ready;
      // check() alone also succeeds when no matching @font-face was declared.
      const faces=await document.fonts.load(font,label.textContent);
      if(style.fontFamily.split(',')[0].trim().replace(/["']/g,'')!==family ||
         !faces.length || !document.fonts.check(font,label.textContent) ||
         !faces.every(face=>face.status==='loaded' && face.family.replace(/["']/g,'')===family))
        throw Error('The Korean feature font did not load offline');
    })()`);
  }finally{window.webContents.session.disableNetworkEmulation();}
  const eu5Rows=(await engine.request('snapshot')).features.filter(f=>f.game==='eu5');
  const eu5Count=eu5Rows.length;
  if(eu5Count!==57)throw Error('Unexpected EU5 row count: '+eu5Count);
  const unlocked=eu5Rows.filter(f=>/^A(1[2-9]|20)$/.test(f.id));
  if(unlocked.length!==9||unlocked.some(f=>f.status==='experimental-validation-hold'))throw new Error('Test channel still holds country modifiers');
  if(!await window.webContents.executeJavaScript(`!document.querySelector('.modifier-session-notice') && !document.querySelector('.test-badge')`))throw new Error('Integrated release identity missing');
  const food=eu5Rows.find(f=>f.id==='A11');
  if(!food||food.status==='experimental-validation-hold'||food.hint!=='영지·지상군 식량 매일 보급')throw new Error('Food availability or compact hint is incorrect');
  const dragLayout=await window.webContents.executeJavaScript(`({ratio:devicePixelRatio,titlebar:getComputedStyle(document.querySelector('.titlebar')).getPropertyValue('-webkit-app-region'),search:getComputedStyle(document.querySelector('.global-search')).getPropertyValue('-webkit-app-region'),button:getComputedStyle(document.querySelector('.back-button')).getPropertyValue('-webkit-app-region'),width:innerWidth,height:innerHeight})`);
  // The GitHub runner can constrain a 1440px window to a smaller screen.
  // Sample the actual gap between controls, not a fixed x coordinate inside search.
  const points=await window.webContents.executeJavaScript(`(()=>{
    const back=document.querySelector('.back-button').getBoundingClientRect();
    const search=document.querySelector('.global-search').getBoundingClientRect();
    const bar=document.querySelector('.titlebar').getBoundingClientRect();
    const gap=(back.right+search.left)/2;
    if(search.left-back.right<8) throw Error('No draggable titlebar gap');
    return [[gap,bar.height/2],[gap,100],[search.left+search.width/2,bar.height/2],
      [back.left+back.width/2,bar.height/2],[2,innerHeight/2]];
  })()`);
  console.log('Frame geometry',JSON.stringify({dragLayout,points}));
  if(process.env.GITHUB_ACTIONS==='true'){window.showInactive();await pause(250);}
  const native=await promisify(execFile)(path.join(__dirname,'NativeFrameProbe.exe'),[window.getNativeWindowHandle().readBigUInt64LE().toString(),String(process.pid),...points.flatMap(([x,y])=>[String(Math.round(x*dragLayout.ratio)),String(Math.round(y*dragLayout.ratio))])],{windowsHide:true});
  const nativeFrame=JSON.parse(native.stdout);fs.writeFileSync(path.join(output,'native-frame.json'),JSON.stringify({dragLayout,points,nativeFrame},null,2));
  if(dragLayout.titlebar!=='drag'||dragLayout.search!=='no-drag'||dragLayout.button!=='no-drag')throw new Error('Invalid Chromium drag CSS');
  if((nativeFrame.style&0x40000)===0||(nativeFrame.style&0x10000)===0)throw new Error('Native resize/maximize style missing');
  if(nativeFrame.hits[0]!==2 || nativeFrame.hits[2]===2 || nativeFrame.hits[3]===2)throw new Error('Titlebar is not native HTCAPTION: '+native.stdout);
  const results=[];
  function checkHotkeyLayout(paired){
    const measure=button=>{
      const box=button.getBoundingClientRect(),row=button.closest('.feature-row').getBoundingClientRect();
      if(!box.width || !box.height || button.scrollWidth>button.clientWidth+1 || button.scrollHeight>button.clientHeight+1 ||
         box.left<row.left-1 || box.right>row.right+1 || box.top<row.top-1 || box.bottom>row.bottom+1)
        throw Error('Clipped shortcut at '+innerWidth+': '+button.innerText);
      return box;
    };
    if(!paired){
      const short=measure(document.querySelector('[data-feature=A1] .hotkey-button'));
      const unassigned=measure(document.querySelector('[data-feature=A2] .hotkey-button'));
      if(short.width>=unassigned.width)throw Error('Num 8 and 단축키 지정 must fit their own labels at '+innerWidth);
      return;
    }
    for(const keys of document.querySelectorAll('.step-keys')){
      const [up,down]=keys.querySelectorAll('.hotkey-button');
      const a=measure(up),b=measure(down);
      if(down.innerText.length>up.innerText.length+2 && b.width<=a.width)
        throw Error('Shortcut pair uses a fixed width: '+keys.innerText);
      // Force a line break independent of the runner's screen size, then restore the fixture.
      const previous=keys.style.maxWidth;
      try{
        keys.style.maxWidth=Math.ceil(Math.max(a.width,b.width)+1)+'px';
        const first=measure(up),second=measure(down);
        if(second.top<first.bottom-1 || second.bottom>keys.getBoundingClientRect().bottom+1 || keys.scrollWidth>keys.clientWidth+1)
          throw Error('Wrapped shortcut pair overlaps or overflows: '+keys.innerText);
      }finally{keys.style.maxWidth=previous;}
    }
  }
  for(const [width,height] of [[1440,900],[1920,1080],[960,620],[1000,650],[1200,700],[1201,700],[1600,900],[1920,1080]]){
    window.setSize(width,height);
    // The runner may constrain the native window, and hidden renderers can
    // keep the previous viewport until Chromium actually paints the frame.
    for(let attempt=0;attempt<20;attempt++){
      await pause(50);
      const [w,h]=window.getContentSize();
      const ready=await window.webContents.executeJavaScript(`Math.abs(innerWidth-${w})<=1 && Math.abs(innerHeight-${h})<=1`);
      if(ready)break;
      await window.webContents.capturePage();
      if(attempt===19)throw Error('Browser viewport did not settle at '+w+'x'+h);
    }
    const state=await window.webContents.executeJavaScript(`({width:innerWidth,height:innerHeight,text:document.body.innerText,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.clientWidth,buttons:document.querySelectorAll('button').length,rows:document.querySelectorAll('.feature-row').length,bridge:typeof window.hexshift.request,node:typeof window.require})`);
    if(!state.text.includes('두카트'))throw new Error('Feature list missing: '+state.text.slice(0,200));
    if(state.scrollWidth>state.width)throw new Error('Horizontal overflow: '+JSON.stringify({...state,text:undefined}));
    if(state.bridge!=='function'||state.node!=='undefined')throw new Error('Bridge isolation failure');
    state.visibleFeatureNames=await window.webContents.executeJavaScript(`(async()=>{
      await document.fonts.ready;
      const pane=document.querySelector('.feature-scroll').getBoundingClientRect();
      const labels=Array.from(document.querySelectorAll('.feature-name > span')).filter(label=>{
        const row=label.closest('.feature-row').getBoundingClientRect();
        return row.top>=pane.top && row.bottom<=pane.bottom;
      });
      if(!labels.length)throw Error('No visible feature labels at '+innerWidth);
      for(const label of labels){
        const family=getComputedStyle(label).fontFamily.split(',')[0].trim().replace(/["']/g,'');
        if(family!=='HEXSHIFT Feature')throw Error('Wrong feature font: '+family);
        if(!label.clientWidth || !label.clientHeight || label.scrollWidth>label.clientWidth+1 || label.scrollHeight>label.clientHeight+1)
          throw Error('Feature name clipped at '+innerWidth+': '+label.textContent);
      }
      return labels.length;
    })()`);
    await window.webContents.executeJavaScript(`(${checkHotkeyLayout.toString()})(false)`);
    const searchBox=await window.webContents.executeJavaScript(`(()=>{
      const label=document.querySelector('.global-search'),hint=label.querySelector('kbd');
      const bar=label.closest('.titlebar').getBoundingClientRect(),box=label.getBoundingClientRect();
      const left=document.querySelector('.back-button').getBoundingClientRect().right;
      const right=document.querySelector('.titlebar-status').getBoundingClientRect().left;
      const style=getComputedStyle(hint);
      if(box.top-bar.top<5 || bar.bottom-box.bottom<5 || Math.abs(box.top+box.bottom-bar.top-bar.bottom)>1)
        throw Error('Search field crowds the title bar');
      if(innerWidth>=940 && (box.left-left<24 || right-box.right<24 || Math.abs(box.left-left-(right-box.right))>1))
        throw Error('Search must stay centred between title bar actions');
      if(innerWidth>=940 && (style.fontFamily!==getComputedStyle(label).fontFamily || parseFloat(style.fontSize)<11 ||
          hint.clientWidth<hint.scrollWidth || hint.textContent!=='Ctrl + F' || !hint.clientWidth))
        throw Error('Missing, clipped or mismatched search shortcut');
      return {x:box.x,width:box.width,height:box.height};
    })()`);
    state.search=searchBox;
    delete state.text;results.push(state);
  }
  const screenshot=await window.webContents.capturePage();fs.writeFileSync(path.join(output,'desktop.png'),screenshot.toPNG());
  window.setSize(1440,900);await pause(200);
  await checkArtwork('eu5');
  const evaluate=code=>window.webContents.executeJavaScript(code).catch(error=>{throw Error(code+' '+error.message);});
  async function click(selector) {
    await evaluate("document.querySelector("+JSON.stringify(selector)+").click()");await pause(95);
  }
  async function clickBack(label) {
    await verify(`(()=>{
      const button=document.querySelector('.back-button:enabled');
      if(!button||button.ariaLabel!==${JSON.stringify(label)}||button.dataset.tooltip!==button.ariaLabel)return false;
      const box=button.getBoundingClientRect();
      return button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2));
    })()`,'Missing or obscured Back action: '+label);
    await click('.back-button');
  }
  async function verify(code,reason) {if(!await evaluate(code)) throw Error(reason);}
  // Inspect the same rows before and after a state change, allowing the user to scroll.
  const eu5Controls=async (readyIds=[],baseline)=>{
    const definitions=eu5Rows.map(({id,kind,targets,stepKeys})=>[id,kind,targets?.length||0,stepKeys?2:1]);
    const inspect=(expected,ready)=>{
      const list=document.querySelector('.feature-scroll');
      const rows=Array.from(list.querySelectorAll('[data-feature]'));
      if(rows.length!==expected.length||list.querySelector('.pending-tag'))throw Error('Missing controls or placeholders on EU5');
      const catalog=new Map(expected.map(([id,...fields])=>[id,fields]));
      return rows.map(row=>{
        const id=row.dataset.feature;
        if(!catalog.has(id))throw Error('Unexpected or duplicate EU5 feature '+id);
        const [kind,choices,keys]=catalog.get(id);
        catalog.delete(id);
        const count=(selector,n)=>{
          const elements=row.querySelectorAll(selector);
          if(elements.length!==n||Array.from(elements).some(e=>!e.offsetWidth))throw Error(id+' expected '+n+' visible '+selector);
        };
        const available=ready.includes(id);
        const numeric=!['toggle','action'].includes(kind);
        const persistent=kind==='modifier'||kind==='toggle';
        count('.hotkey-button:enabled',keys);
        count('.pin-button:enabled',1);
        count('.step-input input:enabled',numeric?1:0);
        count('.step-input button:enabled',numeric?2:0);
        count('.feature-target:enabled',choices?1:0);
        if(choices&&row.querySelector('select').options.length!==choices)throw Error('Incorrect target list: '+id);
        count('.apply-button',persistent?0:1);
        count('.apply-button:enabled',available&&!persistent?1:0);
        count('.toggle-segment button',persistent?2:0);
        count('.toggle-segment button:first-child:enabled',0);
        count('.toggle-segment button:last-child:enabled',available&&persistent?1:0);
        const rect=row.getBoundingClientRect();
        return [id,Math.round(rect.top+list.scrollTop),Math.round(rect.height)];
      });
    };
    const layout=await evaluate('('+inspect.toString()+')('+JSON.stringify(definitions)+','+JSON.stringify(readyIds)+')');
    if(baseline)layout.forEach(([id,top,height],index)=>{
      const [previous,y,h]=baseline[index];
      if(id!==previous||Math.abs(top-y)>1||height!==h)throw Error('EU5 row jumped on connection change: '+id);
    });
    return layout;
  };
  async function checkLiveEdit(id,value,change){
    const start=gameWrites.length;
    await change();
    const message=gameWrites[start];
    const row=projected.features.find(f=>f.game===projected.game&&f.id===id);
    if(gameWrites.length!==start+1||message?.method!=='setEnabled'||message.id!==id||message.enabled!==true||
       message.value!==value||!row.enabled||row.current!==value||row.value!==value)
      throw Error('Expected exactly one live modifier update: '+id);
  }
  async function checkModifier(id){
    const row=projected.features.find(f=>f.game===projected.game&&f.id===id);
    const selector='[data-feature='+id+'] ';
    const initial=row.value,start=gameWrites.length;
    await verify("!document.querySelector('"+selector+".apply-button') && !!document.querySelector('"+selector+".toggle-segment button:last-child:enabled')","Only switches should apply "+id);
    await click(selector+'.step-input button:first-child');
    if(row.value!==initial-row.step||row.enabled||gameWrites.length!==start)throw Error('Inactive edit applied '+id);
    await click(selector+'.toggle-segment button:last-child');
    if(!row.enabled||row.current!==row.value||gameWrites.length!==start+1||gameWrites[start].value!==undefined)
      throw Error('Initial activation should use the current draft: '+id);
    await checkLiveEdit(id,initial,()=>click(selector+'.step-input button:last-child'));
    if(id==='research_rate'){
      // Enter and the subsequent focus loss must never apply the same edit twice.
      const input="document.querySelector('[data-feature=research_rate] .step-input input')";
      // A hidden Electron window changes activeElement without sending the
      // focusin/out events React listens to. Supply those events in that case.
      const typeValue=value=>evaluate(`(()=>{
        const field=${input};
        field.focus();
        if(!document.hasFocus())field.dispatchEvent(new FocusEvent('focusin',{bubbles:true}));
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(field,'${value}');
        field.dispatchEvent(new Event('input',{bubbles:true}));
      })()`);
      const leaveField=()=>evaluate(`(()=>{
        const field=${input};
        field.blur();
        if(!document.hasFocus())field.dispatchEvent(new FocusEvent('focusout',{bubbles:true}));
      })()`);
      const beforeTyping=gameWrites.length;
      await typeValue(initial+2);
      await evaluate(input+".dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}))");
      await leaveField();
      await pause(100);
      if(gameWrites.length!==beforeTyping||Number(await evaluate(input+".value"))!==initial)throw Error('Escape applied or retained a cancelled edit');
      await typeValue(initial+1);
      if(gameWrites.length!==beforeTyping)throw Error('Typing applied an unfinished modifier value');
      await checkLiveEdit(id,initial+1,async()=>{
        await evaluate(input+".dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true,cancelable:true}))");
        await pause(150);
        await leaveField();
        await pause(100);
      });
      await checkLiveEdit(id,initial+2,async()=>{
        await typeValue(initial+2);
        await leaveField();
        await pause(150);
      });
      // Clicking OFF while typing must not send an extra ON before the OFF.
      await typeValue(initial+3);
      await verify("!document.querySelector('[data-feature=research_rate] .toggle-segment button:first-child').dispatchEvent(new MouseEvent('mousedown',{bubbles:true,cancelable:true}))","Off should suppress blur before cancelling the draft");
    }
    const beforeOff=gameWrites.length;
    await click(selector+'.toggle-segment button:first-child');
    if(row.enabled||gameWrites.length!==beforeOff+1||gameWrites.at(-1)?.enabled!==false)
      throw Error('Modifier failed to switch off cleanly: '+id);
  }
  await verify("document.querySelector('.game-facts').innerText.includes('10.5시간') && document.querySelector('.connect-button').innerText==='플레이'","Game facts or play missing");
  const focusSearch=()=>evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'f',code:'KeyF',ctrlKey:true,cancelable:true,bubbles:true}))");
  await focusSearch();
  await verify("document.activeElement===document.querySelector('.global-search input') && !document.querySelector('.global-search kbd').clientWidth","Ctrl+F should focus search and make room for the query");
  await evaluate("document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await verify("document.activeElement!==document.querySelector('.global-search input') && document.querySelector('.global-search kbd').clientWidth>0","Escape should restore the shortcut hint");
  function yellowInfo(node){
    const [r,g,b]=getComputedStyle(node).color.match(/\d+/g).map(Number);
    return r>=190 && g>=150 && r>=g && g>b+30;
  }
  async function checkFeatureHints(rows){
    const controls=await evaluate(`Array.from(document.querySelectorAll('[data-feature] .feature-info'),button=>({
      id:button.closest('[data-feature]').dataset.feature, label:button.ariaLabel,
      closed:button.ariaExpanded==='false' && !button.hasAttribute('aria-describedby'),
      popup:button.hasAttribute('title') || button.getAttributeNames().some(name=>name.startsWith('data-tooltip'))
    }))`);
    if(controls.length!==rows.length)throw Error('Missing info controls');
    for(const row of rows){
      const info=controls.find(item=>item.id===row.id);
      if(!info?.closed || info.popup || !info.label?.includes(row.label) || (row.warning && !info.label.includes(row.warning)))
        throw Error('Incorrect inline help control for '+row.game+' '+row.id);
    }
  }
  async function waitForHelp(condition,reason){
    for(let i=0;i<40;i++){
      if(await evaluate(condition))return;
      await pause(25);
    }
    throw Error(reason);
  }
  const element=selector=>'document.querySelector('+JSON.stringify(selector)+')';
  const hoverHelp=(selector,enter)=>evaluate(`(()=>{
    const button=${element(selector)},box=button.getBoundingClientRect();
    const target=button.querySelector('svg')||button;
    const init={bubbles:true,pointerType:'mouse',isPrimary:true,relatedTarget:document.body,
      clientX:box.left+box.width/2,clientY:box.top+box.height/2};
    target.dispatchEvent(new PointerEvent('${enter?'pointerover':'pointerout'}',init));
  })()`);
  // A hidden BrowserWindow can move activeElement without firing the focus events React needs.
  const focusHelp=(selector,focus)=>evaluate(`(()=>{
    const node=${element(selector)},event=${focus?"'focusin'":"'focusout'"};
    let fired=false;
    node.addEventListener(event,()=>{fired=true},{once:true});
    if(event==='focusin'){
      document.dispatchEvent(new KeyboardEvent('keydown',{key:'Tab',bubbles:true}));
      node.focus({preventScroll:true});
    }else node.blur();
    if(!fired)node.dispatchEvent(new FocusEvent(event,{bubbles:true}));
  })()`);
  async function checkTooltip(selector,expected){
    const button=element(selector);
    await verify(`(()=>{const b=${button};return b?.dataset.tooltip && !b.closest('[title]') && !b.querySelector('[title]')})()`,'Missing custom or duplicate native tooltip: '+selector);
    await hoverHelp(selector,true);
    await waitForHelp("document.querySelector('[role=tooltip]')?.offsetWidth>0",'Missing tooltip for '+selector);
    await verify(`(()=>{
      const tips=document.querySelectorAll('[role=tooltip]'),tip=tips[0],button=${button};
      if(tips.length!==1 || !tip.offsetHeight || tip.innerText.trim()!==${JSON.stringify(expected)})return false;
      const bounds=tip.getBoundingClientRect();
      if(bounds.left<0 || bounds.top<0 || bounds.right>innerWidth || bounds.bottom>innerHeight)return false;
      if(tip.dataset.side!=='left' || bounds.right>=button.getBoundingClientRect().left)return false;
      if(!button.getAttribute('aria-describedby')?.split(/\\s+/).includes(tip.id))return false;
      return ['::before','::after'].every(part=>{
        const style=getComputedStyle(tip,part);
        return style.display==='none'||['none','normal'].includes(style.content);
      });
    })()`,'Expected one left-side tooltip without a tail for '+selector+': '+expected);
    await hoverHelp(selector,false);
    await waitForHelp("!document.querySelector('[role=tooltip]') && !"+button+".hasAttribute('aria-describedby')",'Tooltip did not close on pointer exit');
  }
  async function checkInline(selector,expected,warning=false){
    const button=element(selector);
    await waitForHelp(`${button}.ariaExpanded==='true' && ${button}.closest('.feature-name').querySelector('.feature-effect')?.innerText.includes(${JSON.stringify(expected)})`,'Missing inline help for '+selector+': '+expected);
    await verify(`(()=>{
      const button=${button},effect=button.closest('.feature-name').querySelector('.feature-effect');
      if(document.querySelector('[role=tooltip]') || document.querySelectorAll('.feature-effect').length!==1 ||
         !effect.id || !button.getAttribute('aria-describedby')?.split(/\\s+/).includes(effect.id) ||
         !effect.getBoundingClientRect().width || !effect.getBoundingClientRect().height)return false;
      const rect=effect.getBoundingClientRect(),icon=button.getBoundingClientRect();
      const controls=button.closest('.feature-row').querySelector('.feature-controls').getBoundingClientRect();
      if(rect.left<=icon.right || (rect.right>controls.left && rect.bottom>controls.top) ||
        effect.scrollWidth>effect.clientWidth+1 || effect.scrollHeight>effect.clientHeight+1)return false;
      const warning=effect.querySelector('.feature-effect-warning');
      if(${warning})return warning?.innerText.includes(${JSON.stringify(expected)}) && (${yellowInfo.toString()})(warning);
      return !warning && effect.innerText.trim()===${JSON.stringify(expected)};
    })()`,'Wrong inline effect for '+selector+': '+expected);
  }
  const closedHelp=selector=>waitForHelp(`!document.querySelector('.feature-effect') && ${element(selector)}.ariaExpanded==='false' && !${element(selector)}.hasAttribute('aria-describedby')`,'Inline help did not close: '+selector);
  async function checkHover(selector,expected,warning=false){
    await hoverHelp(selector,true);
    await checkInline(selector,expected,warning);
    await hoverHelp(selector,false);
    await closedHelp(selector);
  }
  const ducatsInfo='[data-feature=A1] .feature-info',ducatsInput='[data-feature=A1] .step-input input';
  const ducatsHint='국고에 10,000두카트 추가';
  const beforeHelp=gameWrites.length;
  await checkHover(ducatsInfo,ducatsHint);
  await hoverHelp(ducatsInfo,true);
  await checkInline(ducatsInfo,ducatsHint);
  await click(ducatsInfo);
  await hoverHelp(ducatsInfo,false);
  await checkInline(ducatsInfo,ducatsHint);
  const stabilityInfo='[data-feature=A2] .feature-info';
  await hoverHelp(stabilityInfo,true);
  await waitForHelp(`${element(stabilityInfo)}.ariaExpanded==='true' && ${element(ducatsInfo)}.ariaExpanded==='false' && document.querySelectorAll('.feature-effect').length===1`,'Hover preview must temporarily replace pinned help');
  await hoverHelp(stabilityInfo,false);
  await checkInline(ducatsInfo,ducatsHint);
  await click(ducatsInfo);
  await closedHelp(ducatsInfo);
  await focusHelp(ducatsInfo,true);
  await checkInline(ducatsInfo,ducatsHint);
  await evaluate(`${element(ducatsInfo)}.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true,cancelable:true}))`);
  await closedHelp(ducatsInfo);
  await focusHelp(ducatsInfo,false);
  for(const [value,expected] of [[-10000,'국고에서 10,000두카트 차감'],[0,'수치 변화 없음'],[10000,ducatsHint]]){
    await focusHelp(ducatsInput,true);
    await waitForHelp(`(()=>{
      const effect=document.querySelector('[data-feature=A1] .feature-name .feature-effect');
      return effect?.id && ${element(ducatsInput)}.getAttribute('aria-describedby')===effect.id &&
        effect.innerText.includes('범위 −1,000,000 ~ 1,000,000') && effect.innerText.includes('조절 단위 10,000');
    })()`,'Ducat input focus must show the range and step');
    await evaluate(`(()=>{
      const input=${element(ducatsInput)};
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'${value}');
      input.dispatchEvent(new Event('input',{bubbles:true}));
    })()`);
    await evaluate(`${element(ducatsInput)}.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true,cancelable:true}))`);
    await waitForHelp(`document.activeElement!==${element(ducatsInput)} && !${element(ducatsInput)}.disabled`,'Enter did not release the ducat input');
    if(!await evaluate('document.hasFocus()'))await focusHelp(ducatsInput,false);
    await checkInline(ducatsInfo,expected);
  }
  await evaluate("document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))");
  await closedHelp(ducatsInfo);
  if(gameWrites.length!==beforeHelp)throw Error('Reading or editing help applied a cheat');
  await checkTooltip('.titlebar-status [aria-label="알림 기록"]','알림 기록');
  async function checkSingleList(){
    await verify("document.querySelectorAll('.main-nav button').length===1 && document.querySelector('.main-nav button span').textContent==='맞춤설정'", "Keep one stable game menu");
    await verify("!document.querySelector('.view-tabs,.view-supported,.list-toolbar') && !/고정한 기능|테스트 기능|전체 기능|지원 기능/.test(document.querySelector('.main-content').innerText)", "Feature tabs should not reappear");
  }
  async function checkCleanView(){
    await checkSingleList();
    await verify("!document.querySelector('.remember-solo') && !/싱글플레이 확인|이 게임에서 선택 기억/.test(document.body.innerText)","Unexpected play confirmation");
    await verify("!document.querySelector('body [title],body [data-tip],body svg title')","Native tooltip left in the app");
    await verify("![document.body.innerText,...Array.from(document.querySelectorAll('[data-tooltip]'),el=>el.dataset.tooltip)].some(text=>/비철인|오프라인 싱글플레이|싱글플레이에서만|싱글플레이 전용/.test(text))","Repeated play-mode copy in the UI or a tooltip");
    await verify("!document.querySelector('.pad-tip') && !/숨겨도 지정한 키|끌어 놓아도 됩니다|최근 20건을 표시/.test(document.body.innerText)","Unnecessary static tips");
    await verify("!document.querySelector('.modifier-session-notice,.build-support,.inline-banner:not(.error),[data-trigger=camera],.rec-stop')","Unwanted banner or recording action");
    await verify("!document.querySelector('.sidebar').innerText.match(/오프라인 싱글플레이 전용|내부 모드 폴더|선택 모드 설치/)","Global game tool or extra sidebar copy");
    await verify("!window.hexshift.video && !window.hexshift.writeVideo && !window.hexshift.finishVideo","Inactive video IPC was exposed");
  }
  async function verifyNoVersionMenu(){
    await verify("!document.querySelector('.quick-wrap [data-group=version],.game-version,.update-info') && !/버전 정보|업데이트 확인/.test(document.querySelector('.quick-wrap').innerText)", "App updates must stay in general settings");
    await verify("['.sidebar .utility-nav','.titlebar-status','.quick-wrap'].every(parent=>document.querySelector(parent+' [data-icon=settings]'))", "Missing settings gear");
  }
  async function checkTools(id){
    await checkCleanView();
    await click('[data-trigger=options]');
    await verifyNoVersionMenu();
    const tool=games[id].tool;
    const expected=tool==='mods'?'내부 모드 폴더':tool==='leaders'?'선택 모드 설치':'';
    const actual=await evaluate("document.querySelector('.quick-wrap [data-game-tool]')?.innerText||''");
    if(actual!==expected)throw Error('Unexpected tool for '+id+': '+actual);
    const saveSelector='.quick-wrap [data-import-save]';
    const showImport=await evaluate("!!document.querySelector('"+saveSelector+"')");
    if(showImport!==!!games[id].saveExtension)throw Error('Unexpected save import for '+id);
    if(showImport){
      await verify("document.querySelector('.quick-wrap').getBoundingClientRect().bottom<innerHeight","Clipped import menu "+id);
      await click(saveSelector);
      if(tools.at(-1)?.join(':')!==id+':import-save')throw Error('Incorrect import IPC '+id);
      await verify("!document.querySelector('.game-pop')","Import menu stayed open");
      await click('[data-trigger=options]');
    }
    if(tool==='mods'){
      await saveScreen(id+'-tools');
      await click('[data-game-tool]');
      if(tools.at(-1)?.join(':')!==id+':mods')throw Error('Incorrect game tool IPC');
    }else if(tool==='leaders'){
      await saveScreen(id+'-tools');
      await click('[data-game-tool]');
      await checkCleanView();
      await verify("!!document.querySelector('[role=dialog][aria-label=\"지휘관 생성 모드\"]')","Installation action must ask first");
      await click('.modal-heading button');
    }else await click('[data-trigger=options]');
    await verify("!document.querySelector('.game-pop')","Menu not dismissed after choosing game tool");
  }
  await checkTools('eu5');
  await click('[data-trigger=options]');
  await click('.quick-wrap>.menu-action:last-of-type');
  await verify("!!document.querySelector('.settings-screen .update-info') && !document.querySelector('.game-pop')","Full settings should open the update controls");
  await click('.settings-close button');
  await click('[data-trigger=options]');
  await click('[data-group=display]');
  await saveScreen('quick-settings');
  await click('.sub-fly [aria-label="단축키 표시"]');
  await verify("getComputedStyle(document.querySelector('.hotkey-button')).display==='none' && document.querySelector('.subtle-check input').checked","Keyboard visibility changed game settings");
  await click('.sub-fly [aria-label="단축키 표시"]');
  await click('.sub-fly [aria-label="게임 배경 표시"]');
  await verify("!getComputedStyle(document.querySelector('.main-content'),'::before').backgroundImage.includes('hero.jpg')","Background did not hide");
  await click('.sub-fly [aria-label="게임 배경 표시"]');
  await click('.quick-wrap>button:nth-child(3)');
  await click('.sub-fly [aria-label="이 게임의 단축키"]');
  await verify("!document.querySelector('.subtle-check input').checked","Per-game hotkey switch ignored");
  await click('.sub-fly [aria-label="이 게임의 단축키"]');
  await click('.save-pill');
  await verify("document.querySelector('.save-pill').dataset.enabled==='true' && !document.querySelector('.pop-save')","Save mode was not enabled");
  await click('[data-trigger=save]');
  await verify("Array.from(document.querySelectorAll('.pop-save .menu-action'), b=>b.innerText.trim()).join('|')==='내보내기|불러오기|저장 폴더 열기'","Mode menu");
  await saveScreen('mode-save');
  await click('[data-trigger=save]');
  await click('.save-pill');
  await verify("document.querySelector('.save-pill').dataset.enabled==='false'","Save mode was not disabled");
  await checkCleanView();
  await click('[data-trigger=gameHelp]');
  await click('.pop-gameHelp .menu-action');
  await checkCleanView();
  await verify("document.querySelector('.modal-heading').innerText.includes('EU5 직접 연결') && document.querySelector('.help-steps').innerText.includes('기존 세이브') && document.querySelector('.help-steps').innerText.includes('13개만 연결')","EU5 help popup failed");
  await click('.modal-heading button');
  // Virtual state only. Never forward a restore or capture a game window in this test.
  const original=await engine.request('snapshot');
  projected=structuredClone(original);
  Object.assign(projected,{country:'KOR',connected:true,processRunning:true,processId:17,offline:true,status:'테스트 연결'});
  projected.settings.savedModes={A1:900,A5:0,A10:0,A11:30,A12:70,A13:99999};
  for(const feature of projected.features)if(feature.game==='eu5')feature.ready=true;
  // Projected fixtures are new observations, even when cloned from an old baseline.
  async function emit(data){window.webContents.send('engine:event',{event:'state',data:engine.stamp(data)});await pause(110);}
  await emit(projected);
  await verify("!document.querySelector('.saved-review')","Disabled switch should not prompt, even with old memory");
  await click('[data-trigger=save]');
  await click('.pop-save .menu-action:nth-of-type(2)');
  await verify("document.querySelectorAll('.saved-review input:checked').length===3","One-time effects included or saved modes missing");
  if(restored.length)throw Error('No automatic restoration');
  await saveScreen('restore');
  await click('.review-actions button:first-child');
  await emit(projected);
  await verify("!document.querySelector('.saved-review')","Dismissed prompt repeated");
  await click('[data-trigger=save]');
  await click('.pop-save .menu-action:nth-of-type(2)');
  await click('.saved-review input');
  await click('.review-actions .primary');
  if(restored.join(',')!=='A12,A10')throw Error('Only selected persistent rows should be restored: '+restored);
  await verify("!document.querySelector('.saved-review')","Completed review stayed open");
  await click('.notice button');
  await checkCleanView();
  await emit(original);
  projected=null;
  const idleLayout=await eu5Controls();
  await click('.play-control .connect-button');
  if(launched.length!==1||launched[0].join(':')!=='eu5:steam')throw Error('Steam action not scoped to selected game');
  if(play.status()?.phase!=='launcher')throw Error('Steam launch did not arm auto-connect');
  projected={...original,processRunning:true,processId:38};
  observed=projected;
  await emit(projected);
  time+=32000;
  await play.tick();
  time+=3000;
  await play.tick();
  await pause(100);
  await verify("!document.querySelector('.play-progress') && !!document.querySelector('.play-control .spinner') && document.querySelector('.play-stage').innerText==='로딩 중'","Loading belongs inside Play");
  await saveScreen('waiting');
  time+=9000;
  await play.tick();
  await pause(100);
  if(attempts.length!==2||attempts.some(p=>p.processId!==38||p.game!=='eu5')||play.status())throw Error('Timed auto-connect failed');
  await verify("document.querySelector('.play-stage').innerText==='로딩 중'","Connected without ready features must keep loading");
  await eu5Controls([],idleLayout);
  projected=structuredClone(projected);
  const firstReady=projected.features.find(f=>f.game==='eu5'&&f.mode==='external'&&f.status!=='experimental-validation-hold');
  firstReady.ready=true;
  await emit(projected);
  await eu5Controls([firstReady.id],idleLayout);
  await verify("document.querySelector('.play-stage').innerText==='플레이 중' && !document.querySelector('.play-control .spinner,[data-trigger=connect]') && document.querySelector('.play-disconnect').ariaLabel==='치트 연결 해제'","Playing state or X missing");
  window.webContents.send('engine:event',{event:'state',data:original});
  await pause(100);
  await verify("document.querySelector('.play-stage')?.innerText==='플레이 중'","An older snapshot overwrote the current session");
  await click('.play-stage');
  if(detached.length)throw Error('Clicking a status must not disconnect');
  await saveScreen('playing');
  await click('.play-disconnect');
  if(detached.join()!=='38'||!projected.processRunning||projected.processId!==38||projected.connected||launched.length!==1)throw Error('X must only disconnect');
  await eu5Controls([],idleLayout);
  await verify("document.querySelector('.play-control .connect-button').innerText==='플레이' && !!document.querySelector('[data-trigger=connect]')","Play missing after disconnect");
  await emit(original);
  projected=null;
  await click('.mini-connect');
  if(launched.length!==2 || !play.status()?.auto)throw Error('Sidebar play did not arm auto-connect');
  await click('.play-disconnect');
  if(play.status())throw Error('Could not cancel connection');
  await click('.play-control .connect-dropdown');
  await click('.plain-launch');
  if(launched.length!==3||play.status()?.auto!==false)throw Error('Play without mods missing');
  observed={...original,processRunning:true,processId:39};await play.tick();
  if(play.status()||attempts.length!==2)throw Error('Bare play activated a connection');
  await click('.favorite-alert .favorite-btn');
  await verify("document.querySelectorAll('.sidebar-favorites [data-game=eu5]').length===1&&!document.querySelector('.sidebar-others [data-game=eu5]')","Favorite was duplicated");
  if(!createPreferences(path.join(output,'data')).get().favorites.includes('eu5'))throw Error('Favorites not saved');
  await evaluate("document.querySelector('.feature-scroll').scrollTop=0");
  window.setSize(960,620);await pause(200);
  await saveScreen('header-small');
  await checkHover(ducatsInfo,ducatsHint);
  await checkTooltip('[data-feature=A1] .pin-button','상단 고정');
  await click('[data-trigger=options]');
  await click('.quick-wrap>button:nth-child(3)');
  await verify("['.game-pop','.sub-fly','.game-facts','.game-actions'].every(selector=>{const r=document.querySelector(selector).getBoundingClientRect();return r.left>=document.querySelector('.main-content').getBoundingClientRect().left && r.right<=innerWidth && r.bottom<=innerHeight;})","Minimum window overflow");
  await verify("!document.querySelector('[data-game-tool]') && document.querySelector('.quick-wrap>.menu-action:last-of-type').getBoundingClientRect().bottom<innerHeight && document.querySelector('.quick-wrap').getBoundingClientRect().bottom<innerHeight", "EU5 menu at minimum size");
  await saveScreen('quick-small');
  await click('[data-trigger=options]');
  window.setSize(1440,900);await pause(200);
  for(const top of [400,800,0,1200,300,0]){
    await window.webContents.executeJavaScript(`document.querySelector('.feature-scroll').scrollTop=${top}`);await pause(35);
    const ids=await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('[data-feature]'),e=>e.dataset.feature)`);
    if(new Set(ids).size!==ids.length||ids.length!==eu5Count)throw new Error('Scroll duplicated or lost feature rows');
  }
  await window.webContents.executeJavaScript(`document.querySelector('[aria-label="게임 연결 메뉴"]').click()`);await pause(30);
  await saveScreen('play-menu');
  if(!await window.webContents.executeJavaScript(`!!document.querySelector('[role=menu]')`))throw new Error('Menu failed to open');
  await window.webContents.executeJavaScript(`document.querySelector('.game-heading').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);await pause(30);
  if(await window.webContents.executeJavaScript(`!!document.querySelector('[role=menu]')`))throw new Error('Menu failed to dismiss');
  await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.utility-nav button')).find(b=>b.textContent.includes('라이브러리')).click()`);await pause(50);
  await verify("document.querySelectorAll('.collection-item').length==="+(extra.length+Object.keys(games).length),"Library entries missing");
  await evaluate("Promise.all(Array.from(document.querySelectorAll('.collection-item img'),img=>img.decode()))");
  await saveScreen('library');
  await click('.library-filters .library-group button:nth-child(2)');
  await verify("document.querySelectorAll('.collection-item').length===1 && !!document.querySelector('.collection-item[data-game=eu5]')","Favorite filter failed");
  await click('.collection-item .favorite-btn');
  await verify("!!document.querySelector('.library-empty')&&!document.querySelector('.sidebar-favorites')&&!!document.querySelector('.sidebar-others [data-game=eu5]')","Favorite removal failed");
  await click('.library-empty button');
  await click('.collection-item[data-game=eu4] .favorite-btn');
  await click('.layout-group button:first-child');
  await verify("!!document.querySelector('.collection-grid')","Grid option failed");
  await saveScreen('library-grid');
  await click('.layout-group button:last-child');
  await click('.library-filters .library-group:nth-of-type(2) button:last-child');
  if(createPreferences(path.join(output,'data')).get().librarySort!=='title')throw Error('Library sort not retained');
  await evaluate(`(()=>{
    const input=document.querySelector('.library-search input');
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'RimWorld');
    input.dispatchEvent(new Event('input',{bubbles:true}));
  })()`);await pause(130);
  await verify("document.querySelectorAll('.collection-item').length===1 && !!document.querySelector('[data-game=steam_294100]')","Search mismatch");
  await verify("document.querySelector('.global-search input').value==='RimWorld'","The title bar must search games in library view");
  await verify("!document.querySelector('.global-search kbd').clientWidth","Do not overlay a library query with the shortcut");
  await click('.collection-item .open-game');
  await verify("document.querySelector('.unimplemented')?.innerText.includes('미구현')&&!document.querySelector('[data-feature]')","Plain game exposed controls");
  await checkSingleList();
  await saveScreen('unimplemented');
  await click('.plain-header .favorite-btn');
  await click('.plain-header .connect-button');
  if(bareGames.join(',')!=='steam_294100'||attempts.length!==2)throw Error('Plain game started an engine session');
  await verify("document.querySelector('.plain-header .connect-button').innerText==='실행 중' && document.querySelector('.mini-connect').disabled && !document.querySelector('.play-disconnect')","Launch-only game was marked as a trainer");
  await click('.plain-header .connect-button');
  if(bareGames.length!==1)throw Error('Duplicate launch-only request');
  await click('.sidebar-favorites [data-game=steam_294100]');
  await click('.plain-header .favorite-btn');
  await click('.sidebar-others [data-game=bsg_eft]');
  await verify("document.querySelector('.plain-header .connect-button').innerText.includes('런처 열기') && !!document.querySelector('.initials-backdrop')&& !document.querySelector('[data-feature]')","Non-Steam entry must remain launch-only");
  await click('.plain-header .connect-button');
  if(bareGames.at(-1)!=='bsg_eft'||attempts.length!==2)throw Error('Vendor launcher accessed the engine');
  await verify("document.querySelector('.plain-header .connect-button').disabled","Vendor title launch repeated");
  await click('.sidebar-others [data-game=ms_jigsaw]');
  await verify("document.querySelector('.game-facts').innerText.includes('Microsoft Store') && !!document.querySelector('.unimplemented')","Microsoft Store entry missing");
  await clickBack('라이브러리로 돌아가기');
  await verify("!!document.querySelector('.library-view .collection-item[data-game=ms_jigsaw]')","Back from a launch-only game must open the library");
  await clickBack('맞춤설정으로 돌아가기');
  await verify("!!document.querySelector('.plain-view .unimplemented')","Library must preserve the last launch-only game");
  await click('.sidebar-others [data-game=eu5]');
  await searchFeatures('두카트');
  await click('.feature-row .hotkey-button');
  await clickBack('단축키 지정 닫기');
  await verify("!document.querySelector('.modal-backdrop') && document.querySelector('.global-search input').value==='두카트'","Closing a dialog must preserve the underlying game search");
  await clickBack('라이브러리로 돌아가기');
  await verify("!!document.querySelector('.library-view .collection-item[data-game=eu5]') && !document.querySelector('.library-search input').value && !!document.querySelector('.utility-nav .active')","Back must open the library without applying the cheat query");
  await click('.titlebar-status [aria-label="일반 설정"]');
  await clickBack('설정 닫기');
  await verify("!document.querySelector('.settings-screen') && !!document.querySelector('.library-view')","Closing settings must keep the active library view");
  window.setSize(1000,650);await pause(200);
  if (await window.webContents.executeJavaScript(`document.querySelector('.library-view').scrollWidth > document.querySelector('.library-view').clientWidth`))
    throw Error('Library artwork exceeds available width');
  await saveScreen('library-small');
  window.setSize(1440,900);await pause(200);
  await clickBack('맞춤설정으로 돌아가기');
  if(await window.webContents.executeJavaScript(`document.querySelectorAll('[data-feature]').length`)!==eu5Count)throw new Error('Library navigation lost rows');
  await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.utility-nav button')).find(b=>b.textContent.includes('설정')).click()`);await pause(70);
  if(!await window.webContents.executeJavaScript(`document.querySelector('.update-info')?.innerText.includes('설치 버전 ${status.current}')`))throw new Error('Version box missing');
  await verify("document.querySelectorAll('.settings-screen .update-info').length===1 && !document.querySelector('.settings-foot')", "Duplicate update information");
  await saveScreen('settings');
  await verify("getComputedStyle(document.querySelector('.wordmark')).color==='rgb(255, 255, 255)' && getComputedStyle(document.querySelector('.wordmark span')).backgroundImage.includes('linear-gradient')","Wordmark gradient missing");
  const offer={...status,latest:nextVersion,status:'available',offerId:'verified-offer'};
  const checkUpdateDialog=(title,buttons)=>verify(`(()=>{
    const modal=document.querySelector('.update-dialog:modal');
    const refs=modal?.getAttribute('aria-describedby');
    return modal?.querySelector('h2')?.innerText===${JSON.stringify(title)} &&
      modal.querySelector('.update-versions span')?.innerText==='v${status.current}' &&
      modal.querySelector('.update-versions strong')?.innerText==='v${nextVersion}' &&
      !modal.querySelector('p,#update-detail') &&
      (refs===null||refs.trim().split(/\\s+/).every(id=>document.getElementById(id))) &&
      Array.from(modal.querySelectorAll('button:enabled'),b=>b.innerText.trim()).join('|')===${JSON.stringify(buttons)};
  })()`,'Unexpected update dialog: '+title);
  window.webContents.send('engine:event',{event:'update',data:offer});await pause(140);
  await checkUpdateDialog('새 버전이 있습니다','나중에|업데이트');
  await saveScreen('update-offer');
  await click('.update-quiet');
  await verify("!document.querySelector('.update-dialog') && !!document.querySelector('.settings-screen')","Deferring closed settings");
  window.webContents.send('engine:event',{event:'update',data:offer});await pause(120);
  await click('.update-primary');
  await checkUpdateDialog('업데이트 다운로드 중','취소');
  await verify("document.querySelector('.update-stats strong')?.innerText==='30%' && document.querySelector('.update-stats span')?.innerText==='41.5 / 138.3 MB'","Download numbers missing");
  await verify("document.querySelector('.update-progress [role=progressbar]').getAttribute('aria-valuenow')==='30'","Approval did not show download progress");
  await saveScreen('update-progress');
  await click('.update-stats button');
  if(JSON.stringify(decisions)!==JSON.stringify([[offer.offerId,false],[offer.offerId,true],[offer.offerId,false]]))throw Error('Incorrect consent or cancel handling');
  await verify("!document.querySelector('.update-dialog')","Transfer cancel did not dismiss");
  for(const [phase,description] of [['verifying','설치 파일 확인 중'],['installing','업데이트 설치 중']]){
    window.webContents.send('engine:event',{event:'update',data:{...offer,status:phase,description}});await pause(120);
    await checkUpdateDialog(description,'');
    await verify(`(()=>{
      const body=document.querySelector('.update-dialog .update-body');
      return !body.querySelector('.update-stats') && body.querySelector('[role=progressbar]')?.offsetWidth>0 &&
        body.innerText.replace(/\\s/g,'')===${JSON.stringify((description+'v'+status.current+'v'+nextVersion).replace(/\s/g,''))};
    })()`,'Missing progress or duplicate update text: '+phase);
  }
  await saveScreen('update-installing');
  window.webContents.send('engine:event',{event:'update',data:{...offer,status:'error',showError:true,description:'업데이트를 완료할 수 없습니다.'}});await pause(120);
  await checkUpdateDialog('업데이트하지 못했습니다','닫기|다시 시도');
  await click('.update-quiet');
  await verify("!document.querySelector('.update-dialog') && !!document.querySelector('.settings-screen')","Update error did not dismiss");
  await click('.settings-rail nav button:nth-child(2)');
  await verify("document.querySelector('.settings-heading h1').textContent==='커스터마이징' && document.querySelector('.settings-rail [aria-current]').textContent==='커스터마이징'", "Customization heading and menu must agree");
  const soundSwitch='[role=switch][aria-label="효과음"]';
  const soundOn=async()=>evaluate("document.querySelector('[aria-label=효과음]').getAttribute('aria-checked')==='true'");
  if(await soundOn())await click(soundSwitch);
  await verify("!document.querySelector('.volume-control input').disabled","Muted effects must still allow volume adjustment");
  async function setVolume(level,type){
    await evaluate("(()=>{const el=document.querySelector('.volume-control input');el.focus();"+
      "Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,"+level+");"+
      "el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('"+type+"',{bubbles:true}));})()");
    await pause(130);
    await verify("document.querySelector('.volume-control output').textContent==='"+level+"%'",'Wrong displayed volume');
    if(await soundOn() || (await engine.request('snapshot')).settings.sound)throw Error('Volume adjustment enabled sound');
    if(createPreferences(path.join(output,'data')).get().volume!==level)throw Error('Muted volume not saved');
  }
  await setVolume(0,'keyup');
  await setVolume(37,'pointerup');
  await evaluate("document.querySelector('.volume-control input').blur()");
  await saveScreen('custom');
  await click('.settings-rail nav button:nth-child(1)');
  await click('.settings-rail nav button:nth-child(2)');
  if(await soundOn())throw Error('Reopening preferences unmuted sound');
  await click(soundSwitch);
  if(!await soundOn() || !await evaluate("document.querySelector('.volume-control input').valueAsNumber===37"))throw Error('Saved volume was lost after unmuting');
  await click('.theme-choices button:nth-child(2)');
  await verify("document.querySelector('.app-shell').classList.contains('tone-violet')","Theme preference ignored");
  if(createPreferences(path.join(output,'data')).get().theme!=='violet')throw Error('Theme persistence');
  await click('.theme-choices button:first-child');
  for(const n of [3,4,5,6,1]){
    await click('.settings-rail nav button:nth-child('+n+')');
    await checkCleanView();
    await verify("document.querySelector('.settings-rail [aria-current]').innerText===document.querySelector('.settings-heading h1').innerText","Settings page not reachable");
  }
  await window.webContents.executeJavaScript(`document.querySelector('.update-info button').click()`);await pause(70);
  if(!await window.webContents.executeJavaScript(`document.querySelector('.update-info').innerText.includes('확인 완료')`))throw new Error('Manual update check failed');
  await window.webContents.executeJavaScript(`document.querySelector('.modal-heading button').click()`);
  await engine.request('selectGame',{game:'eu4'});await pause(150);
  await checkArtwork('eu4');
  await checkTools('eu4');
  await click('[data-trigger=gameHelp]');
  await click('.pop-gameHelp .menu-action');
  await verify("!!document.querySelector('.modal .help-steps')","Missing game help");
  await checkCleanView();
  await click('.modal-heading button');
  await click('.mini-options');
  await verify("document.querySelector('.pref-game').innerText==='Europa Universalis IV'", "Settings must follow the selected game");
  await checkCleanView();
  await saveScreen('eu4-settings');
  await click('.settings-close button');
  await verify("!document.body.innerText.includes('장군과 제독은 일시정지')","Unexpected recruitment tip");
  if(tools.some(([,name])=>name==='leaders'))throw Error('Tool dialog installed without confirmation');
  await click('.play-control .connect-dropdown');
  await verify("document.querySelectorAll('.store-choice').length===3&&document.querySelector('[data-store=steam]').getAttribute('aria-checked')==='true'","EU4 source choices missing");
  await saveScreen('eu4-play');
  await click('[data-store=epic]');
  if(stores[0]?.join(':')!=='eu4:epic')throw Error('Wrong external store');
  await click('.play-control .connect-button');
  if(play.status()?.phase!=='launcher'||!play.status().auto||launched.at(-1)[0]!=='eu4')throw Error('EU4 launch must immediately arm auto-connect');
  await checkCleanView();
  await verify("!document.querySelector('[role=dialog]') && !!document.querySelector('.play-stage .spinner')","Play was interrupted by a dialog");
  await saveScreen('eu4-launching');
  await click('.mini-connect');
  await engine.request('selectGame',{game:'eu5'});await pause(140);
  await engine.request('selectGame',{game:'eu4'});await pause(140);
  await click('.mini-connect');
  if(play.status()?.phase!=='launcher'||!play.status().auto)throw Error('EU4 sidebar must also auto-connect');
  await checkCleanView();
  await click('.mini-connect');
  await click('.titlebar-status [aria-label="일반 설정"]');
  await checkCleanView();
  await click('.settings-close button');
  async function checkFolderOnly(game) {
    await click('[data-trigger=save]');
    await verify("!!document.querySelector('.save-pill[aria-checked=false]:disabled') && " +
      "[...document.querySelectorAll('.pop-save .menu-action')].map(b=>b.innerText.trim()).join('|')==='저장 폴더 열기' && " +
      "!!document.querySelector('.pop-save .menu-action:enabled')",
      game + ' must expose only its folder and never replay one-time or unsupported effects');
    await click('[data-trigger=save]');
  }
  await checkFolderOnly('EU4');
  if(!await window.webContents.executeJavaScript(`document.querySelectorAll('[data-feature]').length===15 && document.body.innerText.includes('제독 무료 모집')`))throw new Error('EU4 feature list missing');
  await engine.request('selectGame',{game:'elden'});await pause(150);
  await checkArtwork('elden');
  await checkFolderOnly('ELDEN RING');
  await verify("document.querySelectorAll('[data-feature] .pending-tag').length===32","Missing unimplemented labels");
  const stepped=(await engine.request('snapshot')).features.filter(row=>row.stepKeys);
  for(const id of new Set(stepped.map(row=>row.game))){
    await engine.request('selectGame',{game:id});await pause(180);
    const pairs=stepped.filter(row=>row.game===id).length;
    await verify("document.querySelectorAll('.feature-row .step-keys').length==="+pairs+
      " && [...document.querySelectorAll('.step-keys')].every(keys=>keys.querySelectorAll('.hotkey-button').length===2)",
      "Missing increment/decrement bindings "+id);
    await evaluate(`(${checkHotkeyLayout.toString()})(true)`);
    if(!cache?.games[id]?.art?.cover&&!cache?.games[id]?.art?.hero)await checkArtwork(id);
    else await saveScreen(id);
  }
  for(const [id,spec] of Object.entries(games)){
    if(spec.kind!=='preview')continue;
    await click('.game-list [data-game="'+id+'"]');
    await checkTools(id);
    const preview=await engine.request('snapshot');
    if(preview.game!==id||preview.connected)throw Error('Incorrect selection '+id);
    const rows=preview.features.filter(row=>row.game===id);
    await checkFeatureHints(rows);
    if(rows.some(row=>row.ready||row.mode!=='pending'))throw Error('Preview exposed actions '+id);
    await verify("document.querySelector('.game-heading h1').textContent==="+JSON.stringify(spec.title),"Preview title "+id);
    await verify("!document.querySelector('.feature-row .apply-button, .feature-row .hotkey-button, .saved-review')","Preview UI must remain read-only");
    if(!rows.length)await verify("!!document.querySelector('[data-testid=unimplemented]')","Missing preview status "+id);
    if(!cache?.games[id]?.art?.cover&&!cache?.games[id]?.art?.hero)await checkArtwork(id);
    else await saveScreen(id);
  }
  // Every trainer, including newly added modules, gets the same live-game
  // check, readiness indicator and disconnect/reconnect controls.
  const playControls=[];
  for(const [id,spec] of Object.entries(games)){
    if(spec.kind!=='trainer')continue;
    const base=await engine.request('selectGame',{game:id});
    await pause(120);
    const rows=base.features.filter(f=>f.game===id);
    await checkFeatureHints(rows);
    const warnings=rows.filter(f=>f.warning).map(f=>[f.id,f.warning]);
    if(warnings.length){
      const markers=await evaluate(`(()=>{
        const expected=Object.fromEntries(${JSON.stringify(warnings)});
        return [...document.querySelectorAll('.feature-warning')].map(node=>{
          const id=node.closest('[data-feature]').dataset.feature;
          const name=node.closest('.feature-name'),bounds=node.getBoundingClientRect();
          if(!node.matches('button.feature-info')||!node.ariaLabel?.includes(expected[id])||
             name.innerText.includes(expected[id])||name.querySelector('.feature-effect-warning'))throw Error('Incorrect inline warning '+id);
          const limit=name.getBoundingClientRect();
          if(!bounds.width || !bounds.height || bounds.right>limit.right+1 || bounds.bottom>limit.bottom+1 ||
             !(${yellowInfo.toString()})(node.querySelector('svg')))throw Error('Clipped or unstyled feature warning '+id);
          return id;
        });
      })()`);
      if(markers.sort().join()!==warnings.map(([key])=>key).sort().join())throw Error('Missing impact warnings for '+id);
      await saveScreen(id+'-warnings');
      const [anchor,warning]=warnings[0];
      const selector='[data-feature="'+anchor+'"] .feature-info';
      await evaluate(`new Promise(resolve=>{
        document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'});
        requestAnimationFrame(()=>resolve(true));
      })`);
      await checkHover(selector,warning,true);
    }
    if(id==='victoria3'){
      await verify(`(()=>{
        const info=id=>document.querySelector('[data-feature='+id+'] .feature-info');
        const yellow=button=>(${yellowInfo.toString()})(button.querySelector('svg'));
        const battle=info('V3_battle'),travel=info('V3_travels'),gold=info('V3_gold');
        return [battle,travel].every(b=>b.matches('.feature-warning')&&yellow(b)) &&
          battle.ariaLabel.includes('AI 플레이어에도 적용') && travel.ariaLabel.includes('AI 적용 가능') &&
          !gold.matches('.feature-warning,[data-tooltip-warning]') && !yellow(gold);
      })()`,'Victoria 3 must distinguish AI impact with yellow info icons only on affected rows');
    }
    if(spec.assistedLaunch)await checkTools(id);
    const pid=80+playControls.length;
    const launches=launched.length, connections=attempts.length, stops=detached.length;
    projected={...base,processRunning:true,processId:pid,connected:false,status:'실행 중',message:''};
    await emit(projected);
    await verify("document.querySelector('.play-control button.connect-button').innerText==='플레이'","Missing Play for "+id);
    await click('.play-control button.connect-button');
    await verify("!document.querySelector('[role=dialog]') && !document.body.innerText.includes('싱글플레이 확인')","Running game asked for confirmation "+id);
    if(attempts.length!==connections+1||attempts.at(-1).game!==id||attempts.at(-1).processId!==pid||launched.length!==launches)
      throw Error('Running game should connect without launching '+id);
    await verify("document.querySelector('.play-stage').innerText==='로딩 중' && !!document.querySelector('.play-stage .spinner')","Loading state "+id);
    await verify("document.querySelector('.titlebar-status').innerText.includes('연결 중') && !document.querySelector('.titlebar-status .connected,.game-link .connected')","Premature connected status "+id);
    await saveScreen(id+'-loading');
    projected=structuredClone(projected);
    const ready=projected.features.find(f=>f.game===id&&f.mode==='external'&&f.status!=='experimental-validation-hold');
    if(!ready)throw Error('Trainer needs one eligible feature '+id);
    ready.ready=true;
    projected.status='연결됨';
    await emit(projected);
    await verify("document.querySelector('.play-stage').innerText==='플레이 중' && document.querySelector('.play-disconnect:enabled').ariaLabel==='치트 연결 해제' && !document.querySelector('.play-stage .spinner')","Ready state "+id);
    await saveScreen(id+'-playing');
    await clickBack('라이브러리로 돌아가기');
    await verify("!!document.querySelector('.library-view') && !!document.querySelector('.titlebar-status .connected')","Back lost the session in the library "+id);
    await clickBack('맞춤설정으로 돌아가기');
    await verify("document.querySelector('.play-stage')?.innerText==='플레이 중' && !!document.querySelector('.main-nav .active')","Back must restore the active game "+id);
    if(detached.length!==stops || launched.length!==launches || attempts.length!==connections+1 || !projected.connected || projected.processId!==pid)
      throw Error('Navigation must not disconnect, relaunch or reconnect '+id);
    if(id==='slotbound'){
      projected.features.find(f=>f.game===id&&f.id==='speed').ready=true;
      await emit(projected);
      await checkModifier('speed');
    }
    if(spec.assistedLaunch){
      const action=projected.features.find(f=>f.game===id&&f.kind==='action');
      if(action){
        action.enabled=true;
        await emit(projected);
        await verify("document.querySelector('[data-feature=\""+action.id+"\"] .apply-button').innerText==='해제'","Active switch should offer release "+id);
        action.enabled=false;
        await emit(projected);
      }
    }
    await verify("document.querySelector('.titlebar-status').innerText.includes('연결됨') && !!document.querySelector('.titlebar-status .connected')","Ready status "+id);
    await click('.play-disconnect');
    if(detached.length!==stops+1||detached.at(-1)!==pid||!projected.processRunning||projected.processId!==pid||projected.connected)
      throw Error('Disconnect must leave game running '+id);
    await click('.mini-connect');
    if(attempts.length!==connections+2||attempts.at(-1).processId!==pid||launched.length!==launches||!projected.connected)
      throw Error('Sidebar should reuse existing process '+id);
    await click('.mini-connect');
    if(detached.length!==stops+2||detached.at(-1)!==pid||!projected.processRunning||projected.connected)
      throw Error('Sidebar should only disconnect '+id);
    // Start closed with the actual per-game defaults. Nothing else may be
    // clicked between Play and the first usable control.
    projected=structuredClone(base);
    await emit(projected);
    await click('.play-control button.connect-button');
    if(launched.length!==launches+1||launched.at(-1)[0]!==id||play.status()?.phase!=='launcher')
      throw Error('A single press must launch and wait for '+id);
    await verify("!document.querySelector('[role=dialog]') && !!document.querySelector('.play-stage .spinner')","Dialog blocked launch "+id);
    observed=projected={...projected,processRunning:true,processId:pid+100};
    await emit(projected);
    await play.tick();
    await pause(75);
    await verify("document.querySelector('.play-stage')?.innerText==='로딩 중' && !document.querySelector('[role=dialog]')","Dialog blocked process detection "+id);
    time+=3000;
    await play.tick();
    if(!projected.connected||!projected.offline||attempts.length!==connections+3||attempts.at(-1).processId!==pid+100)
      throw Error('Automatic connection after launch failed '+id);
    projected.features.find(f=>f.game===id&&f.id===ready.id).ready=true;
    await emit(projected);
    await verify("document.querySelector('.play-stage')?.innerText==='플레이 중' && !document.querySelector('[role=dialog]')","Play needed more than one press "+id);
    await click('.play-disconnect');
    if(!projected.processRunning||projected.connected||launched.length!==launches+1)
      throw Error('Disconnect changed the launched process '+id);
    playControls.push(id);
    projected=null;
    await emit(base);
  }
  await engine.request('selectGame',{game:'elden'});await pause(140);
  const elden=await window.webContents.executeJavaScript(`document.body.innerText`);if(!elden.includes('ELDEN RING'))throw new Error('Elden list unavailable');
  await engine.request('selectGame',{game:'eu5'});await pause(130);
  const profiles=JSON.parse(fs.readFileSync(path.join(engineRoot,'resources','eu5-profile.json'),'utf8'));
  const build=profiles.profiles.find(item=>item.steamBuild==='27086590');
  if(build?.support!=='resources'||profiles.fields.length!==13)throw Error('EU5 profile missing');
  const heldCount=eu5Count-profiles.fields.length;
  buildProfile={steamBuild:build.steamBuild,resourceIds:profiles.fields.map(f=>f.id)};
  await evaluate("window.dispatchEvent(new Event('focus'))");await pause(200);
  await checkCleanView();
  await click('[data-trigger=options]');
  await verifyNoVersionMenu();
  await saveScreen('eu5-tools-current');
  await click('[data-trigger=options]');
  const limitedLayout=await eu5Controls();
  async function captureResearch(name){
    await evaluate("document.querySelector('[data-feature=research_rate]').scrollIntoView({block:'center'})");
    await pause(120);
    await saveScreen(name);
  }
  await captureResearch('eu5-research-offline');
  await evaluate("document.querySelector('.feature-scroll').scrollTop=0");
  await saveScreen('eu5-27086590');
  const featureOrder=()=>evaluate("Array.from(document.querySelectorAll('[data-feature]'),row=>row.dataset.feature)");
  const beforePins=await featureOrder();
  if(beforePins.length!==eu5Count||new Set(beforePins).size!==eu5Count)throw Error('Expected all EU5 features together');
  const pin=id=>click('[data-feature="'+id+'"] .pin-button');
  async function pinWhile(id,during) {
    let release;
    pinGate=new Promise(resolve=>{release=resolve;});
    const selector='[data-feature="'+id+'"] .pin-button';
    const pressed=await evaluate("document.querySelector("+JSON.stringify(selector)+").ariaPressed");
    try {
      await evaluate("document.querySelector("+JSON.stringify(selector)+").focus()");
      await pin(id);
      await during();
    } finally {
      pinGate=undefined;
      release();
    }
    const changed="document.querySelector("+JSON.stringify(selector)+")?.ariaPressed==="+JSON.stringify(pressed==='true'?'false':'true');
    for(let i=0;i<40;i++){
      if(await evaluate(changed))return;
      await pause(50);
    }
    throw Error('Pin state did not settle for '+id);
  }
  // A periodic refresh can arrive before the requested pin moves the row.
  await pinWhile('A5',async()=>emit(await engine.request('snapshot')));
  await verify("document.querySelector('.feature-group:first-child').dataset.section==='pinned' && document.querySelector('.feature-group:first-child .group-heading span').textContent==='고정됨' && document.querySelector('[data-feature]').dataset.feature==='A5'","Pinned features must appear before categories");
  await verify("document.activeElement.matches('[data-feature=A5] .pin-button') && document.querySelectorAll('.feature-heading-row .subtle-check').length===1","Keyboard focus or hotkey toggle lost");
  await click('[data-section=pinned] .group-heading');
  await verify("!document.querySelector('[data-feature=A5]')","Collapsed pinned row leaked into regular categories");
  await pin('A11');
  await verify("document.querySelectorAll('[data-section=pinned] [data-feature]').length===2 && !!document.querySelector('[data-section=pinned] [data-feature=A11] .toggle-segment button:last-child:disabled')","Pinning must preserve disabled actions and reopen the group");
  await eu5Controls();
  const afterPins=await featureOrder();
  if(afterPins.length!==eu5Count||new Set(afterPins).size!==eu5Count)throw Error('Pinning duplicated or lost rows');
  await saveScreen('eu5-pinned');
  const barTop=await evaluate("document.querySelector('.sidebar-library').getBoundingClientRect().top");
  const switchGame=async id=>{
    await click('.game-list [data-game="'+id+'"]');
    await checkSingleList();
    await verify("document.querySelector('.sidebar-library').getBoundingClientRect().top==="+barTop,"Sidebar shifted on "+id);
    await verify("Array.from(document.querySelectorAll('.game-link')).every(link=>getComputedStyle(link).opacity==='1')","Sidebar list faded");
  };
  await switchGame('steam_294100');
  await verify("!!document.querySelector('.unimplemented')","Plain screen missing");
  // Hold the selection IPC so the check observes the transition, not only the final layout.
  let releaseSelection;
  selectionGate=new Promise(resolve=>{releaseSelection=resolve;});
  const listScroll=await evaluate("(()=>{const list=document.querySelector('.sidebar-library');list.scrollTop=68;return list.scrollTop})()");
  try {
    await click('.game-list [data-game=eu4]');
    await verify("!!document.querySelector('.game-link:disabled') && Array.from(document.querySelectorAll('.game-link')).every(link=>getComputedStyle(link).opacity==='1')","Game list flashed while selection was pending");
  } finally {
    selectionGate=undefined;
    releaseSelection();
  }
  for(let i=0;i<40 && !(await evaluate("!!document.querySelector('[data-feature=EU4_adm]')"));i++)await pause(50);
  await checkSingleList();
  await verify("document.querySelector('.sidebar-library').getBoundingClientRect().top==="+barTop+" && document.querySelector('.sidebar-library').scrollTop==="+listScroll,"Game selection shifted the menu or scroll position");
  await evaluate("document.querySelector('.sidebar-library').scrollTop=0");
  await verify("!document.querySelector('[data-section=pinned]') && document.querySelectorAll('[data-feature]').length===15","Pins crossed games");
  await pin('EU4_adm');
  await verify("document.querySelector('[data-feature]').dataset.feature==='EU4_adm' && document.querySelectorAll('[data-feature]').length===15","EU4 pin missing or duplicated");
  await saveScreen('eu4-pinned');
  await pin('EU4_adm');
  await switchGame('eu5');
  await verify("document.querySelectorAll('[data-section=pinned] [data-feature]').length===2","Switch dropped the saved pins");
  await searchFeatures('식량 보급');
  await verify("document.querySelectorAll('[data-feature]').length===1 && !!document.querySelector('[data-section=pinned] [data-feature=A11] .step-input input:enabled') && !!document.querySelector('[data-feature=A11] .hotkey-button:enabled') && !!document.querySelector('[data-feature=A11] .toggle-segment button:last-child:disabled') && !document.querySelector('.pending-tag, [data-feature=A11] .apply-button')","Search must preserve controls on a pinned, unready modifier");
  await searchFeatures('');
  await pinWhile('A11',focusSearch);
  await verify("document.activeElement===document.querySelector('.global-search input')","Late pin update stole search focus");
  async function searchFeatures(query){
    await evaluate("(()=>{const input=document.querySelector('.global-search input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,"+JSON.stringify(query)+");input.dispatchEvent(new Event('input',{bubbles:true}));})()");
    await pause(100);
  }
  await searchFeatures('전쟁 피로도');
  await verify("document.querySelectorAll('[data-feature]').length===1 && !!document.querySelector('[data-section=pinned] [data-feature=A5]')","Search missed pinned row");
  await pin('A5');
  await verify("!document.querySelector('[data-section=pinned]') && !!document.querySelector('[data-feature=A5]')","Unpin lost search result");
  await searchFeatures('');
  if(JSON.stringify(await featureOrder())!==JSON.stringify(beforePins))throw Error('Unpin did not restore original order');
  await verify("!document.querySelector('[data-section=pinned]') && document.querySelectorAll('.subtle-check input').length===1","Empty group or duplicate shortcut control");
  await evaluate("document.querySelector('.feature-scroll').scrollTop=0");
  await click('[data-trigger=save]');
  await verify("document.querySelector('.pop-save')?.innerText.includes('불러오기')&&!document.querySelector('.pop-save [role=switch]')","Build hold must retain file access");
  await click('[data-trigger=save]');
  await click('.play-control .connect-button');
  if(!play.status()?.auto||launched.at(-1).join(':')!=='eu5:steam')throw Error('Current EU5 build did not arm automatic connection');
  await verify("!!document.querySelector('[data-feature=research_rate] .step-input input:enabled') && !document.querySelector('[data-feature=research_rate] .toggle-segment button:enabled')","Research values should stay editable while waiting to play");
  await click('.mini-connect');
  projected=structuredClone(original);
  Object.assign(projected,{country:'KOR',connected:true,processRunning:true,processId:41,offline:true,buildProfile});
  projected.settings.savedModes={A10:0,A11:20,A12:210};
  for(const f of projected.features.filter(f=>f.game==='eu5')){
    f.ready=buildProfile.resourceIds.includes(f.id);
    if(f.id==='A1')f.current=54321;
    if(f.id==='land_speed')f.unavailableReason='지상군 이동 보정 파일을 확인하세요.';
    if(!f.ready)f.status='experimental-validation-hold';
  }
  await emit(projected);
  await eu5Controls(buildProfile.resourceIds,limitedLayout);
  await verify("document.querySelector('[data-feature=A1] .step-input').dataset.tooltip?.replace(/,/g,'')==='현재 54321' && !document.querySelector('[data-feature=A1] .feature-info[data-tooltip]')", "Separate the current game value from the inline action description");
  await verify("document.querySelector('[data-feature=land_speed] .toggle-segment').dataset.tooltip==='지상군 이동 보정 파일을 확인하세요.' && document.querySelector('[data-feature=raise_control] .apply-button').dataset.tooltip==='현재 사용 불가'", "Unavailable features should not say the game is disconnected");
  await verify("document.querySelectorAll('[data-feature] .apply-button:enabled').length===13 && !document.querySelector('.saved-review') && !document.querySelector('[data-feature=A11] .toggle-segment button:enabled')","EU5 connection should allow only 13 one-shot controls");
  const beforeDraft=gameWrites.length;
  await selectControlTarget('raise_control',2);
  await selectControlTarget('control_cap',1);
  await click('[data-feature=control_cap] .step-input button:last-child');
  await verify("document.querySelector('[data-feature=control_cap] .step-input input').value==='126' && document.querySelector('[data-feature=raise_control] select').value==='2' && document.querySelector('[data-feature=control_cap] select').value==='1'","Unready controls must keep their drafts");
  await click('[data-feature=control_cap] .toggle-segment button:last-child');
  await click('[data-feature=raise_control] .apply-button');
  if(gameWrites.length!==beforeDraft)throw Error('Changing an unready EU5 target or value attempted a game write');
  await verify("document.querySelector('.save-pill').getAttribute('aria-checked')==='false'","Remembered values must not force the switch on");
  await evaluate("document.querySelector('[data-feature=A11]').scrollIntoView({block:'center'})");await pause(140);
  await saveScreen('eu5-held');
  projected=structuredClone(original);
  Object.assign(projected,{country:'KOR',connected:true,processRunning:true,processId:42,offline:true,
    buildProfile:{...buildProfile,sessionLink:true}});
  projected.settings.savedModes={};
  for(const f of projected.features.filter(f=>f.game==='eu5'))f.ready=true;
  await emit(projected);
  await eu5Controls(eu5Rows.map(f=>f.id),limitedLayout);
  await captureResearch('eu5-research-playing');
  await checkModifier('research_rate');
  await verify("!!document.querySelector('[data-feature=A11] .toggle-segment') && !!document.querySelector('.save-pill[role=switch]:enabled')","Missing EU5 session controls");
  await verify("document.querySelectorAll('.feature-target:enabled').length===7 && document.querySelectorAll('[data-feature=institution_progress] option').length===19 && document.querySelectorAll('[data-feature=estate_satisfaction] option').length===4", "EU5 target lists missing");
  await verify("document.querySelector('[data-feature=control_cap] .step-input input:enabled')?.value==='125' && !!document.querySelector('[data-feature=control_cap] .toggle-segment button:last-child:enabled')", "Control cap must start off with the default adjustment");
  await verify("document.querySelector('[data-feature=control_cap] select:enabled')?.value==='0' && Array.from(document.querySelectorAll('[data-feature=control_cap] option'),o=>o.textContent).join('|')==='지도에서 선택|국가 전체'", "Control cap must default to the selected location");
  async function selectControlTarget(id,index){
    await evaluate(`(()=>{const select=document.querySelector('[data-feature=${id}] select:enabled');select.value='${index}';select.dispatchEvent(new Event('change',{bubbles:true}))})()`);
    await pause(150);
    if(projected.features.find(f=>f.game==='eu5'&&f.id===id).targetIndex!==index)throw Error('Control target was not sent: '+id+' '+index);
  }
  for(const index of [1,0]){
    await selectControlTarget('control_cap',index);
    await click('[data-feature=control_cap] .toggle-segment button:last-child');
    await verify(`document.querySelector('[data-feature=control_cap] select:disabled')?.value==='${index}' &&
      document.querySelectorAll('.feature-target:enabled').length===6 &&
      !!document.querySelector('[data-feature=control_cap] .step-input input:enabled') &&
      !document.querySelector('[data-feature=control_cap] .apply-button') &&
      !!document.querySelector('[data-feature=control_cap] .toggle-segment button:first-child:enabled')`,
      'Only the active control cap target should be locked');
    await checkLiveEdit('control_cap',125+index,()=>click('[data-feature=control_cap] .step-input button:'+(index?'last':'first')+'-child'));
    const cap=projected.features.find(f=>f.game==='eu5'&&f.id==='control_cap');
    if(!cap.enabled||cap.targetIndex!==index||cap.current!==125+index)throw Error('Control cap value failed to reapply to its locked target');
    await click('[data-feature=control_cap] .toggle-segment button:first-child');
    await verify(`document.querySelector('[data-feature=control_cap] select:enabled')?.value==='${index}'`, 'Stopping the control cap must unlock its target');
  }
  await verify("document.querySelector('[data-feature=raise_control] select:enabled')?.value==='0' && Array.from(document.querySelectorAll('[data-feature=raise_control] option'),o=>o.textContent).join('|')==='자동 1곳|정복지 전체|지도에서 선택'", "Single-location recovery must remain the default");
  for(const index of [1,2])await selectControlTarget('raise_control',index);
  await evaluate("(()=>{const select=document.querySelector('[data-feature=ruler_adm] select');select.scrollIntoView({block:'center'});select.value='1';select.dispatchEvent(new Event('change',{bubbles:true}))})()");
  await pause(150);
  if(projected.features.find(f=>f.game==='eu5'&&f.id==='ruler_adm').targetIndex!==1)throw Error('Target index was not sent');
  await verify("document.querySelector('[data-feature=ruler_adm] select').value==='1' && document.querySelector('[data-feature=ruler_mil] select').value==='0' && document.querySelector('[data-feature=raise_control] select').value==='2'", "Target leaked to another action");
  for(const width of [1210,1024,960,1440]){
    window.setSize(width,width===1440?900:650);await pause(200);
    await verify(`document.querySelectorAll('.feature-target').length===7 && Array.from(document.querySelectorAll('.feature-target')).every(e=>{
      const row=e.closest('.feature-row'),pin=row.querySelector('.pin-button').getBoundingClientRect(),controls=e.parentElement;
      const boxes=Array.from(controls.children,n=>n.getBoundingClientRect()).filter(b=>b.width>0);
      return controls.scrollWidth<=controls.clientWidth+1 && boxes.every((box,i)=>box.right<=pin.left &&
        boxes.slice(0,i).every(b=>box.left>=b.right || box.top>=b.bottom || b.left>=box.right || b.top>=box.bottom));
    })`, 'Feature controls overlap at width '+width);
  }
  await saveScreen('eu5-targets');
  await evaluate("document.querySelector('.feature-scroll').scrollTop=0");await pause(120);
  await click('[data-trigger=options]');
  await verify("!document.querySelector('[data-game-tool]') && !/치트 수첩|내부 모드|연동 파일 설치/.test(document.body.innerText)","Unexpected EU5 mod tool");
  await saveScreen('eu5-session-link');
  await click('[data-trigger=options]');
  await emit(original);
  await eu5Controls([],limitedLayout);
  projected=null;buildProfile=undefined;
  eu5Compatible=false;
  await evaluate("window.dispatchEvent(new Event('focus'))");await pause(200);
  await checkCleanView();
  await verify("document.querySelector('.play-control .connect-button').innerText.includes('게임만 실행')","Incompatible game must visibly use launch only");
  await click('[data-trigger=options]');
  await verifyNoVersionMenu();
  await click('[data-trigger=options]');
  await saveScreen('version-mismatch');
  await click('.play-control .connect-button');
  if(play.status()?.auto!==false||launched.at(-1)[0]!=='eu5')throw Error('Unsupported build should launch without auto-connect');
  await click('.mini-connect');
  window.webContents.send('engine:event',{event:'engineError',data:{message:'Fixture engine disconnect'}});await pause(50);
  if(!await window.webContents.executeJavaScript(`document.body.innerText.includes('Fixture engine disconnect')`))throw new Error('Engine disconnect message missing');
  if(errors.length)throw new Error(errors.join('\n'));
  await engine.shutdown();fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({ok:true,results,errors,gameProcessAccess:false,titlebarSearch:true,scrollPasses:6,unifiedFeatureList:true,pinnedRoundTrip:true,sidebarStable:true,menuDismissal:true,libraryRoundTrip:true,gameMenus:true,gameFacts:true,settingsScreens:6,localModes:true,favorites:true,libraryItems:extra.length+Object.keys(games).length,autoConnect:true,playControls,eu5Build:build.steamBuild,resourceFields:profiles.fields.length,heldFeatures:heldCount,bareGames,restored,mutedVolume:37,recordingDisabled:true,staticBanners:false,tools},null,2));
  console.log('PASS Electron renderer/bridge/resize smoke '+output);window.destroy();app.exit(0);
}).catch(async error=>{console.error(error);fs.writeFileSync(path.join(output,'error.txt'),String(error.stack||error));try{await engine?.shutdown();}catch{}if(window&&!window.isDestroyed())window.destroy();app.exit(1);});
