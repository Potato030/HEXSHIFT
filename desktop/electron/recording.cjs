const fs=require('node:fs');
const path=require('node:path');
const catalog=require('../shared/catalog.generated.json').games;

function matchingWindows(game, sources) {
  if(!Object.hasOwn(catalog,game)) return [];
  const title=catalog[game].title.toLowerCase();
  return sources.filter(item=>{
    if(!item.id.startsWith('window:'))return false;
    const name=item.name.toLowerCase().replace(/[™®]/g,'').trim();
    return name===title || (name.startsWith(title) && /^[\s(-]/.test(name.slice(title.length)));
  });
}

// Only the native Save dialog chooses a destination. Never accept a path from web contents.
function createVideoFile(file) {
  if(!path.isAbsolute(file)||path.extname(file).toLowerCase()!=='.webm')throw Error('WebM 파일을 선택하세요.');
  const fd=fs.openSync(file,'wx');
  let bytes=0,closed=false;
  return {
    append(chunk){
      if(closed || !(chunk instanceof Uint8Array) || !chunk.length || chunk.length>4*1024*1024)
        throw Error('잘못된 녹화 데이터입니다.');
      if(bytes===0 && (chunk[0]!==0x1a || chunk[1]!==0x45 || chunk[2]!==0xdf || chunk[3]!==0xa3))
        throw Error('WebM 형식을 확인하지 못했습니다.');
      let offset=0;
      while(offset<chunk.length) {
        const n=fs.writeSync(fd,chunk,offset,chunk.length-offset);
        if(!n)throw Error('녹화 파일에 쓸 수 없습니다.');
        offset+=n;bytes+=n;
      }
    },
    close(){
      if(closed)return null;
      closed=true;
      fs.closeSync(fd);
      if(!bytes){fs.unlinkSync(file);return null;}
      return file;
    }
  };
}

function registerRecording({win,handle,app,dialog,desktopCapturer,state}) {
  let file=null,choosing=false;
  async function choose(){
    const initial=state();
    if(!initial?.processRunning || !initial.processId || !Object.hasOwn(catalog,initial.game))
      throw Error('먼저 게임을 실행하고 게임 창을 여세요.');
    const sources=await desktopCapturer.getSources({types:['window'],thumbnailSize:{width:0,height:0},fetchWindowIcons:false});
    const targets=matchingWindows(initial.game,sources);
    if(!targets.length)throw Error('선택한 게임의 창이 없습니다. 창 모드 또는 테두리 없는 창 모드에서 다시 시도하세요.');
    const {response}=await dialog.showMessageBox(win,{
      type:'question',title:'게임 화면 녹화',message:'녹화할 게임 창을 선택하세요.',
      detail:'선택한 창만 무음으로 녹화합니다. 저장 위치를 확인하면 녹화가 시작됩니다.',
      buttons:[...targets.map(t=>t.name),'취소'],defaultId:targets.length,cancelId:targets.length,noLink:true
    });
    const target=targets[response];
    if(!target)return null;
    const when=new Date().toISOString().slice(0,19).replace(/[T:]/g,'-');
    const result=await dialog.showSaveDialog(win,{title:'새 녹화 파일 저장 위치',filters:[{name:'WebM',extensions:['webm']}],
      defaultPath:path.join(app.getPath('videos'),'HEXSHIFT-'+initial.game+'-'+when+'.webm')});
    if(result.canceled||!result.filePath)return null;
    const latest=state();
    if(!latest?.processRunning || initial.processId!==latest.processId || initial.game!==latest.game)
      throw Error('게임 상태가 변경되었습니다. 다시 시도하세요.');
    file=createVideoFile(result.filePath);
    return target;
  }
  win.webContents.session.setDisplayMediaRequestHandler(async (request,callback)=>{
    if(choosing||file||!request.userGesture||request.audioRequested||!request.videoRequested||
       win.isDestroyed()||request.frame!==win.webContents.mainFrame){callback(null);return;}
    choosing=true;
    let target=null;
    try{target=await choose();}
    catch(error){
      if(!win.isDestroyed())dialog.showErrorBox('녹화를 시작할 수 없습니다',error.code==='EEXIST'?'기존 파일과 다른 이름으로 저장하세요.':error.message);
    } finally {choosing=false;}
    callback(target?{video:target}:null);
  });
  function finish() {
    const current=file;file=null;
    return current?.close() || null;
  }
  handle('video:write',chunk=>{
    if(!file)throw Error('녹화 파일이 열려 있지 않습니다.');
    file.append(chunk);
  });
  handle('video:finish',finish);
  win.webContents.on('render-process-gone',finish);
  win.once('closed',finish);
  return {active:()=>!!file||choosing};
}
module.exports={matchingWindows,createVideoFile,registerRecording};
