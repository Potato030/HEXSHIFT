// Hidden integration fixture: never discovers or opens a game process.
const {app,BrowserWindow,ipcMain}=require('electron');
const fs=require('node:fs');const path=require('node:path');const {pathToFileURL}=require('node:url');
const {EngineClient}=require('../electron/engine-client.cjs');
const {execFile}=require('node:child_process');const {promisify}=require('node:util');
const root=path.resolve(__dirname,'..');const engineRoot=path.resolve(root,'../build/desktop');
const output=path.join(root,'test-output','electron-'+Date.now());fs.mkdirSync(output,{recursive:true});
app.setPath('userData',path.join(output,'chromium'));
let window,engine;const errors=[];
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
app.whenReady().then(async()=>{
  engine=new EngineClient(path.join(engineRoot,'HEXSHIFT.Engine.exe'),['--root',engineRoot,'--data',path.join(output,'data'),'--no-process-access'],{cwd:engineRoot});
  ipcMain.handle('engine:request',(_e,method,params)=>engine.request(method,params));
  const status={current:require('../package.json').version,latest:null,status:'idle',description:'확인 대기'};
  ipcMain.handle('update:status',()=>status);
  ipcMain.handle('update:check',()=>({...status,description:'확인 완료'}));
  ipcMain.handle('assets:root',()=>pathToFileURL(path.join(engineRoot,'resources')+path.sep).href);
  ipcMain.handle('window:action',()=>{});ipcMain.handle('game:pick-path',()=>null);ipcMain.handle('folder:internal',()=>{});
  window=new BrowserWindow({show:false,width:1440,height:900,titleBarStyle:'hidden',titleBarOverlay:{color:'#11171b',symbolColor:'#cbd3d9',height:40},webPreferences:{preload:path.join(root,'electron/preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,backgroundThrottling:false}});
  engine.on('event',message=>{if(!window.isDestroyed())window.webContents.send('engine:event',message);});
  window.webContents.on('console-message',(_e,level,message)=>{if(level>=3)errors.push(message);});
  window.webContents.on('render-process-gone',(_e,details)=>errors.push(JSON.stringify(details)));
  await window.loadFile(path.join(root,'dist/index.html'));await pause(500);
  const unlocked=await engine.request('snapshot').then(state=>state.features.filter(f=>f.game==='eu5'&&/^A(1[2-9]|20)$/.test(f.id)));
  if(unlocked.length!==9||unlocked.some(f=>f.status==='experimental-validation-hold'))throw new Error('Test channel still holds country modifiers');
  if(!await window.webContents.executeJavaScript(`!!document.querySelector('.modifier-session-notice') && !document.querySelector('.test-badge')`))throw new Error('Integrated release identity missing');
  const food=await engine.request('snapshot').then(state=>state.features.find(f=>f.game==='eu5'&&f.id==='A11'));
  if(!food||food.status==='experimental-validation-hold'||!food.hint.includes('반복 실행과 꺼짐 후 중단 확인')||!food.hint.includes('부족한 식량의 실제 충전량은 미검증'))throw new Error('Food availability/validation scope is incorrect');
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
  for(const [width,height] of [[1440,900],[1920,1080],[1000,650],[1600,900],[1920,1080]]){
    window.setSize(width,height);await pause(200);
    if(window.isVisible())await window.webContents.executeJavaScript('new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))');
    const state=await window.webContents.executeJavaScript(`({width:innerWidth,height:innerHeight,text:document.body.innerText,scrollWidth:document.documentElement.scrollWidth,bodyWidth:document.body.clientWidth,buttons:document.querySelectorAll('button').length,rows:document.querySelectorAll('.feature-row').length,bridge:typeof window.hexshift.request,node:typeof window.require})`);
    if(!state.text.includes('두카트'))throw new Error('Feature list missing: '+state.text.slice(0,200));
    if(state.scrollWidth>state.width)throw new Error('Horizontal overflow: '+JSON.stringify({...state,text:undefined}));
    if(state.bridge!=='function'||state.node!=='undefined')throw new Error('Bridge isolation failure');
    delete state.text;results.push(state);
  }
  const screenshot=await window.webContents.capturePage();fs.writeFileSync(path.join(output,'desktop.png'),screenshot.toPNG());
  for(const top of [400,800,0,1200,300,0]){
    await window.webContents.executeJavaScript(`document.querySelector('.feature-scroll').scrollTop=${top}`);await pause(35);
    const ids=await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('[data-feature]'),e=>e.dataset.feature)`);
    if(new Set(ids).size!==ids.length||ids.length!==27)throw new Error('Scroll duplicated or lost feature rows');
  }
  await window.webContents.executeJavaScript(`document.querySelector('[aria-label="게임 연결 메뉴"]').click()`);await pause(30);
  if(!await window.webContents.executeJavaScript(`!!document.querySelector('[role=menu]')`))throw new Error('Menu failed to open');
  await window.webContents.executeJavaScript(`document.querySelector('.game-heading').dispatchEvent(new PointerEvent('pointerdown',{bubbles:true}))`);await pause(30);
  if(await window.webContents.executeJavaScript(`!!document.querySelector('[role=menu]')`))throw new Error('Menu failed to dismiss');
  await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.utility-nav button')).find(b=>b.textContent.includes('라이브러리')).click()`);await pause(50);
  if(await window.webContents.executeJavaScript(`document.querySelectorAll('.game-card').length`)!==3)throw new Error('Library cards missing');
  await window.webContents.executeJavaScript(`document.querySelector('.back-button').click()`);await pause(50);
  if(await window.webContents.executeJavaScript(`document.querySelectorAll('[data-feature]').length`)!==27)throw new Error('Library navigation lost rows');
  await window.webContents.executeJavaScript(`Array.from(document.querySelectorAll('.utility-nav button')).find(b=>b.textContent.includes('설정')).click()`);await pause(70);
  if(!await window.webContents.executeJavaScript(`document.querySelector('.update-info')?.innerText.includes('설치 버전 ${status.current}')`))throw new Error('Version box missing');
  await window.webContents.executeJavaScript(`document.querySelector('.update-info button').click()`);await pause(70);
  if(!await window.webContents.executeJavaScript(`document.querySelector('.update-info').innerText.includes('확인 완료')`))throw new Error('Manual update check failed');
  await window.webContents.executeJavaScript(`document.querySelector('.modal-heading button').click()`);
  await engine.request('selectGame',{game:'eu4'});await pause(150);
  if(!await window.webContents.executeJavaScript(`document.querySelectorAll('[data-feature]').length===15 && document.body.innerText.includes('제독 무료 모집')`))throw new Error('EU4 feature list missing');
  await engine.request('selectGame',{game:'elden'});await pause(150);
  const elden=await window.webContents.executeJavaScript(`document.body.innerText`);if(!elden.includes('ELDEN RING'))throw new Error('Elden list unavailable');
  window.webContents.send('engine:event',{event:'engineError',data:{message:'Fixture engine disconnect'}});await pause(50);
  if(!await window.webContents.executeJavaScript(`document.body.innerText.includes('Fixture engine disconnect')`))throw new Error('Engine disconnect message missing');
  if(errors.length)throw new Error(errors.join('\n'));
  await engine.shutdown();fs.writeFileSync(path.join(output,'result.json'),JSON.stringify({ok:true,results,errors,gameProcessAccess:false,scrollPasses:6,menuDismissal:true,libraryRoundTrip:true},null,2));
  console.log('PASS Electron renderer/bridge/resize smoke '+output);window.destroy();app.exit(0);
}).catch(async error=>{console.error(error);fs.writeFileSync(path.join(output,'error.txt'),String(error.stack||error));try{await engine?.shutdown();}catch{}if(window&&!window.isDestroyed())window.destroy();app.exit(1);});
