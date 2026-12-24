'use strict';
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const crypto = require('node:crypto');
const {Readable, Transform} = require('node:stream');
const {pipeline} = require('node:stream/promises');
const {execFile,spawn} = require('node:child_process');
const run = require('node:util').promisify(execFile);

const setupName='HEXSHIFT-Setup.exe';
const maxBytes = 512 * 1024 * 1024;
const hosts = new Set(['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com']);
const versionPattern = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})$/;
function validVersion(v) {
  return typeof v === 'string' && versionPattern.test(v) && v.split('.').every(n => Number(n) <= 65535);
}
function newer(a,b) {
  if (!validVersion(a) || !validVersion(b)) throw Error('Invalid release version');
  const left=a.split('.').map(Number), right=b.split('.').map(Number);
  for (let i=0;i<3;i++) if (left[i]!==right[i]) return left[i]>right[i];
  return false;
}
function validRepo(repo) {
  return typeof repo==='string' && /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,99}$/.test(repo) && !repo.endsWith('.git');
}
function selectRelease(release, installed) {
  if (!release || release.draft!==false || release.prerelease!==false) return null;
  const tag=release.tag_name;
  if (typeof tag!=='string' || !tag.startsWith('v') || !validVersion(tag.slice(1))) throw Error('Invalid stable release tag');
  const version=tag.slice(1);
  if (!newer(version,installed)) return {version};
  const matches=release.assets?.filter(a=>a?.name===setupName && a.state==='uploaded');
  if (matches?.length!==1) throw Error('Missing Windows installer');
  const {id,size,digest}=matches[0];
  if (!Number.isSafeInteger(id) || id<=0 || !Number.isSafeInteger(size) || size<4096 || size>maxBytes ||
      typeof digest!=='string' || !/^sha256:[0-9a-f]{64}$/i.test(digest)) throw Error('Invalid asset metadata or missing SHA-256');
  return {version,asset:{id,size,hash:digest.slice(7).toLowerCase()}};
}
function apiRepo(repo) {
  if (!validRepo(repo)) throw Error('Invalid repository');
  return 'https://api.github.com/repos/'+repo;
}
async function getRelease(repo, installed, get, signal) {
  const response=await get(apiRepo(repo)+'/releases/latest',{
    headers:{Accept:'application/vnd.github+json','User-Agent':'HEXSHIFT/'+installed},redirect:'error',signal
  });
  if (response.status===404) return null;
  if (!response.ok) throw Error('GitHub HTTP '+response.status);
  const chunks=[];let bytes=0;
  for await(const part of response.body) {
    if ((bytes+=part.length)>2*1024*1024) throw Error('Release metadata too large');
    chunks.push(part);
  }
  return selectRelease(JSON.parse(Buffer.concat(chunks).toString('utf8')),installed);
}
async function download(repo,asset,file,get,signal) {
  const options={headers:{Accept:'application/octet-stream','User-Agent':'HEXSHIFT'},redirect:'manual',signal};
  let response=await get(apiRepo(repo)+'/releases/assets/'+asset.id,options);
  if ([301,302,303,307,308].includes(response.status)) {
    await response.body?.cancel();
    const to=new URL(response.headers.get('location'));
    if(to.protocol!=='https:' || to.port || to.username || to.password || !hosts.has(to.hostname))
      throw Error('Untrusted asset redirect');
    response=await get(to.href,{redirect:'error',signal});
  }
  if (response.status!==200 || !response.body) throw Error('Asset HTTP '+response.status);
  const hash=crypto.createHash('sha256');let size=0;
  const guard=new Transform({transform(chunk,enc,done){
    if((size+=chunk.length)>asset.size) return done(Error('Oversize asset'));
    hash.update(chunk);done(null,chunk);
  }});
  await pipeline(Readable.fromWeb(response.body),guard,fs.createWriteStream(file,{flags:'wx'}),{signal});
  if (size!==asset.size || hash.digest('hex')!==asset.hash) throw Error('Release checksum mismatch');
}
async function verifySetup(executable,file,asset,version) {
  await run(executable,['--verify-setup',file,asset.hash,version],{windowsHide:true,timeout:60000});
}
function launchSetup(file,args) {
  return new Promise((resolve,reject)=>{
    const child=spawn(file,args,{cwd:path.dirname(file),stdio:'ignore',detached:true,shell:false});
    child.once('error',reject);
    child.once('spawn',()=>{child.unref();resolve();});
  });
}
function checkBundle(dir,version,repo) {
  const meta=JSON.parse(fs.readFileSync(path.join(dir,'resources','app','package.json'),'utf8'));
  if (meta.version!==version || meta.name!=='hexshift-desktop' || meta.main!=='electron/main.cjs' ||
      meta.updateRepository!==repo) throw Error('Release identity mismatch');
  for (const name of ['HEXSHIFT.exe','resources/app/electron/main.cjs','resources/app/dist/index.html',
      'resources/engine/HEXSHIFT.Engine.exe','resources/engine/runtime/HEXSHIFT.Trainer.dll',
      'resources/engine/runtime/HEXSHIFT.Native.dll','resources/ExtractUpdate.exe']) {
    if (!fs.lstatSync(path.join(dir,name)).isFile()) throw Error('Invalid package file');
  }
}
// Only remove our own completed installer. Never follow links or remove unrelated files.
function cleanupApplied(root,installed,log) {
  const prefix='.hexshift-update-'+installed+'-';
  try {
    for(const entry of fs.readdirSync(root,{withFileTypes:true})) {
      if(!entry.isDirectory() || !entry.name.startsWith(prefix) ||
         !/^[A-Za-z0-9]{6}$/.test(entry.name.slice(prefix.length))) continue;
      const folder=path.join(root,entry.name), file=path.join(folder,setupName);
      if(!fs.lstatSync(folder).isDirectory()) continue;
      if(fs.lstatSync(file,{throwIfNoEntry:false})?.isFile()) fs.unlinkSync(file);
      if(!fs.readdirSync(folder).length) fs.rmdirSync(folder);
    }
  } catch {log('Update cleanup deferred');}
}

function updatePrompt(installed,latest) {
  return {
    type:'warning',title:'HEXSHIFT 업데이트',message:'새 버전 '+latest+'이 있습니다. 업데이트하시겠습니까?',
    detail:'설치된 버전 '+installed+'  →  최신 버전 '+latest+'\n\n최신 버전이 아니면 게임 업데이트 이후 일부 기능이 정상적으로 작동하지 않을 수 있습니다.\n\n동의하시면 지금 내려받고 앱을 종료할 때 설치합니다. 다음 실행부터 새 버전이 적용됩니다.',
    buttons:['업데이트','나중에'],defaultId:1,cancelId:1,noLink:true
  };
}

function createUpdater({directory,repo,installed,enabled,ask,notify=()=>{},log=()=>{},get=fetch,verify=verifySetup,launch=launchSetup}) {
  const root=path.dirname(directory), current='electron-'+installed;
  const marker=path.join(root,'current.version');
  const verifier=path.join(directory,'resources','ExtractUpdate.exe');
  const active=enabled && validRepo(repo) && validVersion(installed);
  const controller=new AbortController();
  let state={current:installed,latest:null,status:active?'idle':'disabled',
    description:active?'업데이트를 확인할 수 있습니다.':'업데이트 저장소가 설정된 배포판에서 사용할 수 있습니다.'};
  let pending, task, stopped=false;
  function publish(status,description,latest=state.latest){
    state={current:installed,latest,status,description};
    if (!stopped) notify(state);
    return state;
  }
  function checkInstall(){
    if(path.basename(directory)!==current || !fs.lstatSync(marker).isFile() ||
       fs.readFileSync(marker,'utf8').trim()!==current || !fs.lstatSync(path.join(root,'HEXSHIFT.exe')).isFile())
      throw Error('Invalid launcher directory or version marker');
  }
  const timeout=ms=>AbortSignal.any([controller.signal,AbortSignal.timeout(ms)]);
  const discard=async folder=>{
    if(folder) await fsp.rm(folder,{recursive:true,force:true,maxRetries:2}).catch(()=>log('Update cleanup failed'));
  };
  async function runCheck(){
    let folder;
    try {
      publish('checking','GitHub에서 정식 버전을 확인하고 있습니다.',null);
      checkInstall();
      cleanupApplied(root,installed,log);
      const release=await getRelease(repo,installed,get,timeout(12000));
      if(stopped) return state;
      if(!release) return publish('unavailable','공개된 정식 버전을 찾지 못했습니다.');
      const {asset,version}=release;
      if(!asset) return publish('current','최신 버전을 사용하고 있습니다.',version);
      publish('available','새 버전이 있습니다.',version);
      const accepted=await ask(updatePrompt(installed,version));
      if(stopped || accepted!==true)
        return publish('deferred','업데이트를 미뤘습니다. 일부 기능이 정상적으로 작동하지 않을 수 있습니다.');
      publish('downloading','업데이트를 내려받아 검증하고 있습니다. 완료 전 종료하면 취소됩니다.');
      folder=await fsp.mkdtemp(path.join(root,'.hexshift-update-'+version+'-'));
      const file=path.join(folder,setupName);
      await download(repo,asset,file,get,timeout(300000));
      controller.signal.throwIfAborted();
      await verify(verifier,file,asset,version);
      controller.signal.throwIfAborted();
      pending={version,asset,file,folder}; folder=null;
      return publish('ready','다운로드 완료. 앱을 종료하면 설치가 시작됩니다. 설치가 끝난 뒤 다시 실행하세요.');
    } catch(error) {
      if(stopped) return state;
      log('Update check failed: '+error.message);
      return publish('error','업데이트를 완료할 수 없습니다. 인터넷 연결과 설치 폴더를 확인해 주세요.');
    } finally {await discard(folder);}
  }
  function check(){
    if(!active || stopped || pending) return Promise.resolve(state);
    if(!task) task=runCheck().finally(()=>{task=null;});
    return task;
  }
  // The installer waits for this process and owns the final version switch.
  async function close(){
    stopped=true;controller.abort();
    if(!pending) return false;
    const {version,asset,file,folder}=pending;pending=null;
    try {
      checkInstall();
      if(!fs.lstatSync(folder).isDirectory() || !fs.lstatSync(file).isFile()) throw Error('Invalid installer path');
      await verify(verifier,file,asset,version);
      await launch(file,['/SILENT','/SP-','/NORESTART','/DIR='+root,'/WAITPID='+process.pid]);
      return true;
    } catch(error) {
      await discard(folder);
      throw error;
    }
  }
  return {status:()=>state,check,close};
}
module.exports={validVersion,validRepo,newer,selectRelease,updatePrompt,createUpdater,getRelease,download,checkBundle};
