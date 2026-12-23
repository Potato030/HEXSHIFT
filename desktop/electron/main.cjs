const {app,BrowserWindow,ipcMain,dialog,shell,screen,Menu}=require('electron');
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
let mainWindow,engine,lastState,quitting=false,closing=false,toast;
function broadcast(message){if(mainWindow&&!mainWindow.isDestroyed())mainWindow.webContents.send('engine:event',message);}
function log(message){try{fs.mkdirSync(dataRoot,{recursive:true});fs.appendFileSync(path.join(dataRoot,'desktop.log'),new Date().toISOString()+' '+message+'\n');}catch{}}
function senderAllowed(event){return mainWindow&&!mainWindow.isDestroyed()&&event.sender===mainWindow.webContents&&event.senderFrame===mainWindow.webContents.mainFrame;}
function handle(name,callback){ipcMain.handle(name,async(event,...args)=>{if(!senderAllowed(event))throw new Error('허용되지 않은 창입니다.');return callback(...args);});}
function showNotice(notice){
  const settings=lastState?.settings;if(!settings||(!settings.toasts&&!settings.sound))return;
  if(toast&&!toast.isDestroyed())toast.close();
  const area=screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  const config={...notice,sound:!!settings.sound,audio:pathToFileURL(path.join(engineRoot,'resources','sounds',notice.error?'error.wav':'execute.wav')).href};
  toast=new BrowserWindow({width:420,height:106,x:area.x+area.width-444,y:area.y+60,frame:false,resizable:false,show:false,focusable:false,skipTaskbar:true,alwaysOnTop:true,backgroundColor:'#1a2025',webPreferences:{preload:path.join(__dirname,'toast-preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,additionalArguments:['--hexshift-notice='+Buffer.from(JSON.stringify(config)).toString('base64')]}});
  toast.setIgnoreMouseEvents(true);const current=toast;
  current.loadFile(path.join(__dirname,'toast.html'));
  current.once('ready-to-show',()=>{if(settings.toasts&&!current.isDestroyed())current.showInactive();});
  setTimeout(()=>{if(!current.isDestroyed())current.close();},3600);
}
async function safeClose(){
  if(closing)return;closing=true;
  try{if(engine)await engine.shutdown();
    try {await updater?.close();}
    catch(error){log('Update install failed: '+error.message);dialog.showErrorBox('업데이트 설치 실패','기존 버전을 유지합니다. 설치 폴더의 쓰기 권한과 여유 공간을 확인하세요.');}
    quitting=true;app.quit();}
  catch(error){closing=false;log(error.stack||error.message);dialog.showErrorBox('HEXSHIFT 종료 확인 필요','치트 엔진 정리를 확인하지 못했습니다. 게임 상태를 확인하고 다시 종료하세요.\n'+error.message);}
}
function createWindow(){
  let saved={};try{saved=JSON.parse(fs.readFileSync(path.join(dataRoot,'desktop-window.json'),'utf8'));}catch{}
  mainWindow=new BrowserWindow({width:Math.max(1000,Math.min(saved.width||1440,2400)),height:Math.max(650,Math.min(saved.height||900,1600)),minWidth:960,minHeight:620,show:false,backgroundColor:'#0e1114',title:identity.name,icon:path.join(engineRoot,'resources','icons','hexshift.ico'),titleBarStyle:'hidden',titleBarOverlay:{color:'#11171b',symbolColor:'#cbd3d9',height:40},webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,sandbox:true,nodeIntegration:false,webSecurity:true}});
  mainWindow.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  mainWindow.webContents.on('will-navigate',event=>event.preventDefault());
  mainWindow.webContents.on('render-process-gone',(_event,details)=>{log('Renderer exited '+details.reason);broadcast({event:'engineError',data:{message:'화면 프로세스가 종료되었습니다. 앱을 다시 열어 주세요.'}});safeClose();});
  mainWindow.on('close',event=>{if(quitting)return;event.preventDefault();const bounds=mainWindow.getNormalBounds();try{fs.mkdirSync(dataRoot,{recursive:true});fs.writeFileSync(path.join(dataRoot,'desktop-window.json'),JSON.stringify({...bounds,maximized:mainWindow.isMaximized()}));}catch{}safeClose();});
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
    handle('update:status',()=>updater.status());
    handle('update:check',()=>updater.check());
    createWindow();
    mainWindow.once('show',()=>{void updater.check();});
    const exe=path.join(engineRoot,'HEXSHIFT.Engine.exe');
    engine=new EngineClient(exe,['--root',engineRoot,'--data',dataRoot],{cwd:engineRoot});
    engine.on('log',log);engine.on('event',message=>{if(message.event==='state')lastState=message.data;broadcast(message);if(message.event==='notice')showNotice(message.data);});
    handle('engine:request',async(method,params)=>{validateRequest(method,params);
      const result=await engine.request(method,params);
      if(result?.features)lastState=result;
      return result;
    });
    handle('assets:root',()=>pathToFileURL(path.join(engineRoot,'resources')+path.sep).href);
    handle('window:action',action=>{if(action==='minimize')mainWindow.minimize();else if(action==='maximize'){if(mainWindow.isMaximized())mainWindow.unmaximize();else mainWindow.maximize();}else if(action==='close')mainWindow.close();else throw new Error('알 수 없는 창 요청');});
    handle('game:pick-path',async game=>{if(!['eu5','eu4','elden'].includes(game))throw new Error('지원하지 않는 게임');const filename=game==='eu5'?'eu5.exe':game==='eu4'?'eu4.exe':'eldenring.exe';const result=await dialog.showOpenDialog(mainWindow,{title:'실행 중인 게임의 파일 선택',properties:['openFile'],filters:[{name:filename,extensions:['exe']}]});if(result.canceled)return null;if(path.basename(result.filePaths[0]).toLowerCase()!==filename)throw new Error(filename+' 파일을 선택하세요.');return engine.request('setGamePath',{game,path:result.filePaths[0]});});
    handle('eu4:install-leaders',async()=>{
      const root=path.join(app.getPath('documents'),'Paradox Interactive','Europa Universalis IV','mod');
      require('./eu4-leaders.cjs').installLeaders(root);
    });
    handle('folder:internal',async()=>{const target=path.join(app.getPath('documents'),'Paradox Interactive','Europa Universalis V','mod');if(!fs.existsSync(target))throw new Error('내부 모드 폴더가 없습니다.');const error=await shell.openPath(target);if(error)throw new Error(error);});
  }).catch(error=>{log(error.stack||error.message);dialog.showErrorBox('HEXSHIFT 시작 오류',error.message);quitting=true;app.quit();});
  app.on('before-quit',event=>{if(!quitting){event.preventDefault();safeClose();}});
  app.on('window-all-closed',()=>{if(!quitting)safeClose();});
}
