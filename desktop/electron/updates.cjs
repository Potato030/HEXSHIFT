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
async function download(repo,asset,file,get,signal,onProgress=()=>{}) {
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
    hash.update(chunk);onProgress(size);done(null,chunk);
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
// Setup can still hold the download open when the updated app first starts.
// Retire only this completed update, never pending releases or other files.
function cleanupApplied(root,installed,log,attempt=0) {
  const prefix='.hexshift-update-'+installed+'-';
  let retry=false;
  try {
    for(const entry of fs.readdirSync(root,{withFileTypes:true})) {
      if(!entry.isDirectory() || !entry.name.startsWith(prefix) ||
         !/^[A-Za-z0-9]{6}$/.test(entry.name.slice(prefix.length))) continue;
      const folder=path.join(root,entry.name), file=path.join(folder,setupName);
      try {
        if(!fs.lstatSync(folder).isDirectory()) continue;
        const info=fs.lstatSync(file,{throwIfNoEntry:false});
        if(info?.isFile() && info.nlink===1) fs.unlinkSync(file);
        if(!fs.readdirSync(folder).length) fs.rmdirSync(folder);
      } catch {retry=true;}
    }
  } catch {retry=true;}
  if(retry && attempt<4) setTimeout(()=>cleanupApplied(root,installed,log,attempt+1),1500*(attempt+1)).unref();
  else if(retry) log('Update cleanup deferred');
}

function createUpdater({directory,repo,installed,enabled,onLaunched,notify=()=>{},log=()=>{},get=fetch,verify=verifySetup,launch=launchSetup}) {
  const root=path.dirname(directory);
  const marker=path.join(root,'current.version');
  const verifier=path.join(directory,'resources','ExtractUpdate.exe');
  const active=enabled && validRepo(repo) && validVersion(installed);
  const lifetime=new AbortController();
  let state={current:installed,latest:null,status:active?'idle':'disabled',
    description:active?'업데이트를 확인할 수 있습니다.':'이 빌드는 자동 업데이트를 사용하지 않습니다.'};
  let offer, checking, transfer, started=false;
  function publish(status,description,latest=state.latest,info={}) {
    state={current:installed,latest,status,description,...info};
    if (!lifetime.signal.aborted) notify(state);
    return state;
  }
  function checkInstall(){
    const folder=path.basename(directory);
    const current=folder==='bin' ? installed : 'electron-'+installed;
    if((folder!=='bin' && folder!==current) || !fs.lstatSync(directory).isDirectory() ||
       !fs.lstatSync(root).isDirectory() || !fs.lstatSync(marker).isFile() ||
       fs.readFileSync(marker,'utf8').trim()!==current || !fs.lstatSync(path.join(root,'HEXSHIFT.exe')).isFile())
      throw Error('Invalid launcher directory or version marker');
  }
  async function runCheck(){
    try {
      publish('checking','업데이트를 확인하고 있습니다.',null);
      checkInstall();
      cleanupApplied(root,installed,log);
      const release=await getRelease(repo,installed,get,AbortSignal.any([lifetime.signal,AbortSignal.timeout(12000)]));
      if(lifetime.signal.aborted) return state;
      if(!release) return publish('unavailable','공개된 정식 버전을 찾지 못했습니다.');
      const {asset,version}=release;
      if(!asset) return publish('current','최신 버전을 사용하고 있습니다.',version);
      offer={id:crypto.randomUUID(),asset,version};
      return publish('available','새 버전이 있습니다.',version,{offerId:offer.id,total:asset.size});
    } catch(error) {
      log('Update check failed: '+error.message);
      return publish('error','업데이트를 확인할 수 없습니다. 잠시 후 다시 시도하세요.');
    }
  }
  function check(){
    if(!active || lifetime.signal.aborted || transfer || offer || started) return Promise.resolve(state);
    if(!checking) checking=runCheck().finally(()=>{checking=null;});
    return checking;
  }

  // Only the main process owns the URL, verified metadata, paths and installer arguments.
  async function install({asset,version,id}) {
    const controller=new AbortController();
    transfer=controller;
    const signal=AbortSignal.any([lifetime.signal,controller.signal,AbortSignal.timeout(300000)]);
    let folder, last=-1;
    try {
      if(typeof onLaunched!=='function') throw Error('Missing application shutdown handler');
      checkInstall();
      const progress=received=>{
        const percent=Math.floor(received*100/asset.size);
        if(percent===last || signal.aborted) return;
        last=percent;
        publish('downloading','업데이트 다운로드 중',version,{offerId:id,received,total:asset.size,percent});
      };
      progress(0);
      folder=await fsp.mkdtemp(path.join(root,'.hexshift-update-'+version+'-'));
      const file=path.join(folder,setupName);
      await download(repo,asset,file,get,signal,progress);
      signal.throwIfAborted();
      publish('verifying','설치 파일 확인 중',version);
      await verify(verifier,file,asset,version);
      signal.throwIfAborted();
      checkInstall();
      if(!fs.lstatSync(folder).isDirectory() || !fs.lstatSync(file).isFile())
        throw Error('Invalid installer path');
      await verify(verifier,file,asset,version);
      signal.throwIfAborted();
      checkInstall();
      publish('installing','업데이트 설치 중',version);
      // The installer waits on this PID. Keep the running app usable if spawning fails.
      await launch(file,['/SILENT','/SP-','/NORESTART','/DIR='+root,'/WAITPID='+process.pid]);
      started=true;
      folder=null;
    } catch(error) {
      if(folder) await fsp.rm(folder,{recursive:true,force:true,maxRetries:2}).catch(()=>log('Update cleanup failed'));
      if(lifetime.signal.aborted) return state;
      if(controller.signal.aborted) return publish('deferred','다운로드를 취소했습니다.',version);
      log('Update failed: '+error.message);
      return publish('error','업데이트를 완료할 수 없습니다. 다시 시도하세요.',version,{showError:true});
    } finally {
      transfer=null;
    }
    await onLaunched();
    return state;
  }

  async function respond(id,accept) {
    if(lifetime.signal.aborted || started || typeof accept!=='boolean' || typeof id!=='string') return state;
    if(!accept && transfer && state.status==='downloading' && id===state.offerId) {
      transfer.abort();
      return state;
    }
    if(!offer || id!==offer.id) return state;
    const selected=offer;
    offer=null;
    if(!accept) return publish('deferred','업데이트를 미뤘습니다.');
    return install(selected);
  }
  function close() {
    lifetime.abort();
    offer=null;
  }
  return {status:()=>state,check,respond,close};
}
module.exports={validVersion,validRepo,newer,selectRelease,createUpdater,getRelease,download,checkBundle};
