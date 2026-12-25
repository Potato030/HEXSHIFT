const {app,BrowserWindow,ipcMain,dialog,shell,screen,Menu,desktopCapturer}=require('electron');
const path=require('node:path');
const fs=require('node:fs');
const {pathToFileURL}=require('node:url');
const {EngineClient}=require('./engine-client.cjs');
const {validateRequest}=require('./protocol.cjs');
const {createUpdater}=require('./updates.cjs');
let updater;
const appRoot=path.resolve(__dirname,'..');
const engineRoot=app.isPackaged?path.join(process.resourcesPath,'engine'):path.resolve(appRoot,'../build/desktop');
const {appIdentity,migrateSettings}=require('./app-identity.cjs');
const identity=appIdentity(process.env.LOCALAPPDATA||app.getPath('appData'));
app.setName(identity.name);
app.setAppUserModelId('HEXSHIFT.Desktop');
app.setPath('userData',identity.userData);
const dataRoot=identity.dataRoot;
const {createPreferences,noticeBounds,gameExecutable}=require('./preferences.cjs');
const preferences=createPreferences(dataRoot);
let mainWindow,engine,lastState,quitting=false,closing=false,toast,recording,playSession;
function broadcast(message){if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('engine:event',message);}
function log(message){try{fs.mkdirSync(dataRoot,{recursive:true});fs.appendFileSync(path.join(dataRoot,'desktop.log'),new Date().toISOString()+' '+message+'\n');}catch{}}
function senderAllowed(event){return mainWindow&&!mainWindow.isDestroyed()&&event.sender===mainWindow.webContents&&event.senderFrame===mainWindow.webContents.mainFrame;}
function handle(name,callback){ipcMain.handle(name,async(event,...args)=>{if(!senderAllowed(event))throw new Error('허용되지 않은 창입니다.');return callback(...args);});}
function showNotice(notice,preview=false){
  const options=preferences.get();
  const visible=preview || (lastState?.settings.toasts && !options.mutedToasts.includes(lastState.game));
  const settings=lastState?.settings;if(!settings||(!visible&&!settings.sound))return;
  if(toast&&!toast.isDestroyed())toast.close();
  const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const config={...notice,volume:options.volume/100,sound:!!settings.sound&&!preview,audio:pathToFileURL(path.join(engineRoot,'resources','sounds',notice.error?'error.wav':'execute.wav')).href};
  toast=new BrowserWindow({...noticeBounds(area,options.position),frame:false,resizable:false,show:false,focusable:false,skipTaskbar:true,alwaysOnTop:true,backgroundColor:'#1a2025',webPreferences:{preload:path.join(__dirname,'toast-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,additionalArguments:['--hexshift-notice='+Buffer.from(JSON.stringify(config)).toString('base64')]}});
  toast.setIgnoreMouseEvents(true);const current=toast;
  current.loadFile(path.join(__dirname,'toast.html'));
  current.once('ready-to-show',()=>{if(visible&&!current.isDestroyed())current.showInactive();});
  setTimeout(()=>{if(!current.isDestroyed())current.close();},options.duration*1000);
}
async function safeClose(){
  if(closing)return;closing=true;
  try{
    if(recording?.active() && mainWindow && !mainWindow.isDestroyed()){
      broadcast({event:'stopRecording'});
      for(let attempt=0;attempt<100 && recording.active();attempt++)await new Promise(done=>setTimeout(done,50));
      if(recording.active()){
        closing=false;
        dialog.showErrorBox('녹화 종료 확인','열린 창을 확인하고 녹화 저장이 끝나면 다시 종료하세요.');
        return;
      }
    }
    playSession?.clear();
    if(engine)await engine.shutdown();
    try {await updater?.close();}
    catch(error){log('Update install failed: '+error.message);dialog.showErrorBox('업데이트 설치 실패','기존 버전을 유지합니다. 설치 폴더의 쓰기 권한과 여유 공간을 확인하세요.');}
    quitting=true;app.quit();}
  catch(error){closing=false;log(error.stack||error.message);dialog.showErrorBox('HEXSHIFT 종료 확인 필요','치트 엔진 정리를 확인하지 못했습니다. 게임 상태를 확인하고 다시 종료하세요.\n'+error.message);}
}
function createWindow(){
  let saved={};try{saved=JSON.parse(fs.readFileSync(path.join(dataRoot,'desktop-window.json'),'utf8'));}catch{}
  mainWindow=new BrowserWindow({width:Math.max(1000,Math.min(saved.width||1440,2400)),height:Math.max(650,Math.min(saved.height||900,1600)),minWidth:960,minHeight:620,show:false,backgroundColor:'#0e1114',title:identity.name,icon:path.join(engineRoot,'resources','icons','hexshift.ico'),titleBarStyle:'hidden',titleBarOverlay:{color:'#11171b',symbolColor:'#cbd3d9',height:40},webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true}});
  mainWindow.setAlwaysOnTop(preferences.get().alwaysOnTop);
  mainWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  mainWindow.webContents.on('will-navigate',event=>event.preventDefault());
  mainWindow.webContents.on('render-process-gone',(_event,details)=>{log('Renderer exited '+details.reason);broadcast({event:'engineError',data:{message:'화면 프로세스가 종료되었습니다. 앱을 다시 열어 주세요.'}});safeClose();});
  mainWindow.on('close',event=>{if(quitting)return;event.preventDefault();
    if(preferences.get().minimizeOnClose && updater?.status().status!=='ready' && !closing){mainWindow.minimize();return;}
    const bounds=mainWindow.getNormalBounds();try{fs.mkdirSync(dataRoot,{recursive:true});fs.writeFileSync(path.join(dataRoot,'desktop-window.json'),JSON.stringify({...bounds,maximized:mainWindow.isMaximized()}));}catch{}safeClose();});
  mainWindow.once('ready-to-show',()=>{if(saved.maximized!==false)mainWindow.maximize();mainWindow.show();});
  mainWindow.loadFile(path.join(appRoot,'dist','index.html'));
}
if(!app.requestSingleInstanceLock()){app.quit();}else{
  app.on('second-instance',()=>{if(mainWindow){if(mainWindow.isMinimized())mainWindow.restore();mainWindow.focus();}});
  app.whenReady().then(()=>{
    Menu.setApplicationMenu(null);
    try { migrateSettings(identity); } catch (error) { log('Settings migration failed: '+error.message); }
    updater=createUpdater({
      directory:path.dirname(process.execPath),installed:app.getVersion(),
      enabled:app.isPackaged,repo:require('../package.json').updateRepository || '',log,
      ask:async options=>!closing && (await dialog.showMessageBox(mainWindow,options)).response===0,
      notify:data=>{if(!closing)broadcast({event:'update',data});}
    });
    handle('preferences:get',()=>preferences.get());
    const {gameInfo,libraryInfo,steamUri,storeUri,extraSteamUri,steamExecutable,jigsawInstalled,battlestateLauncher,fileBuild}=require('./game-info.cjs');
    handle('game:library',async()=>{
      const data=await libraryInfo();
      const profile=path.join(engineRoot,'resources','eu5-profile.json');
      if(data.games.eu5.installed){
        const build=await fileBuild(await steamExecutable('eu5'),profile);
        if(build)Object.assign(data.games.eu5,build);
      }
      const local=preferences.get().customFiles.eu5;
      if(local){
        const build=await fileBuild(local,profile);
        if(build)Object.assign(data.games.eu5,{localCompatible:build.compatible,localProfile:build.profile});
      }
      return data;
    });
    handle('game:store',(game,store)=>shell.openExternal(storeUri(game,store)));
    handle('game:play-extra',async id=>{
      if(closing||playSession.status())throw Error('진행 중인 실행 요청을 먼저 확인하세요.');
      if(id==='bsg_eft'){
        const launcher=await battlestateLauncher();
        if(!launcher)throw Error('Battlestate Games 런처 설치를 확인하세요.');
        const error=await shell.openPath(launcher);
        if(error)throw Error(error);
        return;
      }
      if(id==='ms_jigsaw' && jigsawInstalled()){
        return new Promise((resolve,reject)=>require('node:child_process').execFile(
          path.join(process.env.SystemRoot,'explorer.exe'),['shell:AppsFolder\\Microsoft.MicrosoftJigsaw_8wekyb3d8bbwe!App'],
          {windowsHide:true},error=>error&&error.code!==1?reject(error):resolve()));
      }
      await shell.openExternal(await extraSteamUri(id));
    });
    handle('preferences:patch',delta=>{
      if(delta && Object.hasOwn(delta,'customFiles'))throw Error('실행 파일 선택 메뉴를 이용하세요.');
      const saved=preferences.patch(delta);
      if (Object.hasOwn(delta,'alwaysOnTop')) mainWindow.setAlwaysOnTop(saved.alwaysOnTop);
      return saved;
    });
    handle('preferences:preview',()=>showNotice({heading:'HEXSHIFT',message:'게임 위 알림은 이 위치에 표시됩니다.',error:false},true));
    handle('update:status',()=>updater.status());
    handle('update:check',()=>updater.check());
    createWindow();
    recording=require('./recording.cjs').registerRecording({win:mainWindow,app,handle,desktopCapturer,dialog,state:()=>lastState});
    mainWindow.once('show',()=>{void updater.check();});
    const exe=path.join(engineRoot,'HEXSHIFT.Engine.exe');
    engine=new EngineClient(exe,['--root',engineRoot,'--data',dataRoot],{cwd:engineRoot});
    playSession=require('./play-session.cjs').createPlaySession({
      state:()=>lastState,
      request:(method,params)=>engine.request(method,params),
      progress:data=>broadcast({event:'play',data}),
      notice:message=>broadcast({event:'notice',data:{heading:'자동 연결 중지',message,error:true}}),
      async launch(game,source,valid){
        const active=()=>valid()&&!closing&&lastState?.game===game&&!lastState.connected&&!lastState.processRunning;
        const opts=preferences.get();
        const local=source==='local';
        const target=local?opts.customFiles[game]:await steamExecutable(game);
        const installed=await gameInfo();
        if(local && (!target || (!opts.localGames.includes(game) && installed[game]?.installed)))throw Error('먼저 게임 실행 파일을 등록하세요.');
        const url=local?null:steamUri(game,installed);
        if(!active())return;
        if(target){
          gameExecutable(game,target);
          if(!fs.statSync(target).isFile())throw Error('게임 실행 파일을 다시 선택하세요.');
          const pathName=game==='elden'?'eldenPath':game+'Path';
          if(lastState.settings[pathName]?.toLowerCase()!==target.toLowerCase()){
            await engine.request('setGamePath',{game,path:target});
          }
        }
        if(!active())return;
        if(local){
          const error=await shell.openPath(target);
          if(error)throw Error(error);
        }else await shell.openExternal(url);
      }
    });
    handle('game:play',(game,source,auto)=>{
      if(closing)throw Error('앱을 종료하는 중입니다.');
      return playSession.start(game,source,auto);
    });
    handle('game:cancel-play',()=>playSession.cancel());
    handle('game:play-status',()=>playSession.status());
    engine.on('log',log);engine.on('event',message=>{
      if(message.event==='state')lastState=message.data;
      if(message.event==='engineError')playSession.clear();
      broadcast(message);
      if(message.event==='state')void playSession.tick();
      if(message.event==='notice')showNotice(message.data);
    });
    handle('engine:request',async(method,params)=>{validateRequest(method,params);
      if(playSession.status()){
        if(['selectGame','disconnect'].includes(method) || (method==='setPreferences'&&params.offline===false))
          await playSession.cancel();
        if(method==='connect')throw Error('자동 연결을 먼저 취소하세요.');
      }
      const result=await engine.request(method,params);
      if(result?.features)lastState=result;
      return result;
    });
    handle('assets:root',()=>pathToFileURL(path.join(engineRoot,'resources')+path.sep).href);
    handle('window:action',action=>{if(action==='minimize')mainWindow.minimize();else if(action==='maximize'){if(mainWindow.isMaximized())mainWindow.unmaximize();else mainWindow.maximize();}else if(action==='close')mainWindow.close();else if(action==='quit')return safeClose();else throw new Error('알 수 없는 창 요청');});
    async function selectPath(game,file){
      if (!file || lastState?.game!==game || lastState.connected || lastState.processRunning || playSession.status()) throw new Error('현재 게임을 종료한 후 다시 선택하세요.');
      gameExecutable(game,file);
      const result=await engine.request('setGamePath',{game,path:file});
      if(game!=='elden'){
        const opts=preferences.get();
        preferences.patch({customFiles:{...opts.customFiles,[game]:file},localGames:[...opts.localGames,game]});
      }
      return result;
    }
    handle('game:drop-path',selectPath);
    handle('game:pick-path',async game=>{
      const filename=gameExecutable(game);
      const result=await dialog.showOpenDialog(mainWindow,{title:'게임 실행 파일 선택',properties:['openFile'],filters:[{name:filename,extensions:['exe']}]});
      return result.canceled?null:selectPath(game,result.filePaths[0]);
    });
    handle('eu4:install-leaders',async()=>{
      const root=path.join(app.getPath('documents'),'Paradox Interactive','Europa Universalis IV','mod');
      require('./eu4-leaders.cjs').installLeaders(root);
    });
    handle('folder:internal',async()=>{const target=path.join(app.getPath('documents'),'Paradox Interactive','Europa Universalis V','mod');if(!fs.existsSync(target))throw new Error('내부 모드 폴더가 없습니다.');const error=await shell.openPath(target);if(error)throw new Error(error);});
  }).catch(error=>{log(error.stack||error.message);dialog.showErrorBox('HEXSHIFT 시작 오류',error.message);quitting=true;app.quit();});
  app.on('before-quit',event=>{if(!quitting){event.preventDefault();safeClose();}});
  app.on('window-all-closed',()=>{if(!quitting)safeClose();});
}
