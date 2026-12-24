const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {newer,validRepo,selectRelease,createUpdater,updatePrompt} = require('../electron/updates.cjs');
const repo='example/example-app';
const expected=Buffer.alloc(4096,65);
const digest='sha256:'+crypto.createHash('sha256').update(expected).digest('hex');
function metadata() {
  return {tag_name:'v2.0.14',draft:false,prerelease:false,
    assets:[{name:'HEXSHIFT-Setup.exe',state:'uploaded',size:expected.length,digest,id:123}]};
}
function fixture(t,opts={}){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'update-test-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true,maxRetries:5}));
  const directory=path.join(root,'electron-2.0.13');
  fs.mkdirSync(directory);
  fs.writeFileSync(path.join(root,'current.version'),'electron-2.0.13\r\n');
  fs.writeFileSync(path.join(root,'HEXSHIFT.exe'),'launcher');
  const requests=[],events=[],dialogs=[];
  async function get(url,params){
    requests.push(url);
    if(url.endsWith('/latest'))return opts.meta ? opts.meta() : Response.json(metadata());
    if(url.endsWith('/assets/123'))return new Response(null,{status:302,headers:{location:opts.location || 'https://release-assets.githubusercontent.com/sample'}});
    return new Response(opts.bytes||expected);
  }
  const launches=[],checks=[];
  async function verify(exe,file,asset,version){
    checks.push(file);
    assert.equal(exe,path.join(directory,'resources','ExtractUpdate.exe'));
    assert.equal(path.basename(file),'HEXSHIFT-Setup.exe');
    assert.equal(version,'2.0.14');
    assert.equal(asset.hash,digest.slice(7));
    assert.deepEqual(fs.readFileSync(file),expected);
    if(opts.wrongProduct) throw Error('Unexpected setup identity');
  }
  async function launch(file,args){launches.push({file,args});}
  const updater=createUpdater({directory,installed:'2.0.13',repo,enabled:true,get,verify,launch,
    ask:async dialog=>{dialogs.push(dialog);return opts.consent===true;},
    notify:s=>events.push(s.status),...opts.overrides});
  const read=(name='current.version')=>fs.readFileSync(path.join(root,name),'utf8').trim();
  return {updater,launches,checks,requests,events,dialogs,root,read,directory};
}
test('stable numeric versions, trusted repository and asset format',()=>{
  assert.ok(newer('2.0.10','2.0.9'));
  assert.ok(!newer('2.0.10','2.0.10'));
  assert.ok(!newer('1.90.10','2.0.10'));
  for(const invalid of ['2.0','2.0.10-beta','2.0.000','999999.0.0','2.0.0/'])assert.throws(()=>newer(invalid,'1.0.0'));
  for(const invalid of ['../repo','https://github.com/a/b','a/b?x=1','a/b/c','user/repo.git'])assert.ok(!validRepo(invalid));
  for(const flag of ['draft','prerelease']) assert.equal(selectRelease({...metadata(),[flag]:true},'1.0.0'),null);
  for(const change of [{name:'HEXSHIFT-2.0.14-win-x64.zip'},{name:'other.exe'},{digest:null},{size:0},{size:1e10},{id:-1},{state:'open'}]){
    const m=metadata();Object.assign(m.assets[0],change);assert.throws(()=>selectRelease(m,'1.0.0'));
  }
  const dup=metadata();dup.assets.push(dup.assets[0]);assert.throws(()=>selectRelease(dup,'1.0.0'));
});
test('no automatic downloads, warning and cancel default',async t=>{
  const {updater,requests,dialogs,read}=fixture(t);
  assert.equal((await updater.check()).status,'deferred');
  assert.deepEqual(dialogs,[updatePrompt('2.0.13','2.0.14')]);
  assert.match(dialogs[0].detail,/정상적으로 작동하지 않을 수 있습니다/);
  assert.equal(dialogs[0].defaultId,1);assert.equal(dialogs[0].cancelId,1);
  assert.deepEqual(requests,['https://api.github.com/repos/'+repo+'/releases/latest']);
  assert.equal(await updater.close(),false);assert.equal(read(),'electron-2.0.13');
});
test('approved installer is downloaded once, verified twice and launched only on shutdown',async t=>{
  const {updater,requests,dialogs,read,events,directory,root,launches,checks}=fixture(t,{consent:true});
  const [a,b]=await Promise.all([updater.check(),updater.check()]);
  assert.equal(a.status,'ready');assert.equal(b.status,'ready');
  assert.equal(read(),'electron-2.0.13');assert.equal(dialogs.length,1);
  assert.equal(requests.length,3);
  assert.deepEqual(events,['checking','available','downloading','ready']);
  await updater.check(); assert.equal(dialogs.length,1);
  assert.equal(launches.length,0);assert.equal(checks.length,1);
  assert.equal(await updater.close(),true);
  assert.equal(read(),'electron-2.0.13');assert.ok(fs.existsSync(directory));
  assert.deepEqual(checks,[checks[0],checks[0]]);
  assert.deepEqual(launches,[{file:checks[0],args:['/SILENT','/SP-','/NORESTART','/DIR='+root,'/WAITPID='+process.pid]}]);
  assert.equal(await updater.close(),false);
});
test('network, identity, hash, length and redirect errors leave the install unchanged',async t=>{
  for(const bad of [{wrongProduct:true},{bytes:Buffer.alloc(4096)},{bytes:Buffer.alloc(3)},{bytes:Buffer.alloc(4097)},
    {location:'http://release-assets.githubusercontent.com/x'},{location:'https://evil.example.org/x'},
    {meta:()=>new Response(null,{status:403})},{meta:()=>{throw Error('offline');}}]){
    const {updater,read,root}=fixture(t,{...bad,consent:true});
    assert.equal((await updater.check()).status,'error');
    assert.equal(await updater.close(),false); assert.equal(read(),'electron-2.0.13');
    assert.equal(fs.readdirSync(root).length,3);
  }
});
test('missing release, equal or older install candidate never prompts',async t=>{
  for(const tag of ['v2.0.12','v2.0.13',null]){
    const {updater,dialogs}=fixture(t,{meta:()=>tag?Response.json({...metadata(),tag_name:tag}):new Response(null,{status:404})});
    assert.equal((await updater.check()).status,tag?'current':'unavailable');
    assert.equal(dialogs.length,0);
  }
});
test('development build, unset repo and invalid launch marker skip the network',async t=>{
  for(const overrides of [{enabled:false},{repo:''},{}]){
    const {updater,requests,root}=fixture(t,{overrides});
    if(!Object.keys(overrides).length)fs.writeFileSync(path.join(root,'current.version'),'other');
    await updater.check();assert.equal(requests.length,0);
  }
});
test('changed marker or tampered installer blocks activation',async t=>{
  for(const moved of [true,false]){
    const {updater,root,read,checks,launches}=fixture(t,{consent:true});
    assert.equal((await updater.check()).status,'ready');
    if(moved) fs.writeFileSync(path.join(root,'current.version'),'new-install');
    else fs.writeFileSync(checks[0],'changed');
    await assert.rejects(updater.close());
    assert.equal(launches.length,0);assert.ok(!fs.existsSync(checks[0]));
    assert.equal(read(),moved?'new-install':'electron-2.0.13');
  }
});
test('closing during confirmation cannot trigger download',async t=>{
  let resume;
  const {updater,requests,read}=fixture(t,{overrides:{ask:()=>new Promise(resolve=>{resume=resolve;})}});
  const result=updater.check();
  await new Promise(resolve=>setImmediate(resolve));
  await updater.close();resume(true);await result;
  assert.equal(requests.length,1);assert.equal(read(),'electron-2.0.13');
});
test('failed launch keeps current version usable and removes staged installer',async t=>{
  const {updater,checks,read}=fixture(t,{consent:true,overrides:{launch:async()=>{throw Error('launch failed');}}});
  assert.equal((await updater.check()).status,'ready');
  await assert.rejects(updater.close(),/launch failed/);
  assert.equal(read(),'electron-2.0.13');assert.ok(!fs.existsSync(checks[0]));
});
test('clean up only the completed installer, retaining other files and pending updates',async t=>{
  const {updater,root}=fixture(t);
  const folder=fs.mkdtempSync(path.join(root,'.hexshift-update-2.0.13-'));
  const other=fs.mkdtempSync(path.join(root,'.hexshift-update-2.0.14-'));
  for(const dir of [folder,other]) fs.writeFileSync(path.join(dir,'HEXSHIFT-Setup.exe'),expected);
  fs.writeFileSync(path.join(folder,'notes.txt'),'keep');
  await updater.check();
  assert.deepEqual(fs.readdirSync(folder),['notes.txt']);
  assert.deepEqual(fs.readdirSync(other),['HEXSHIFT-Setup.exe']);
});
