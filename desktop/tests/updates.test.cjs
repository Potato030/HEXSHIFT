const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {newer,validRepo,selectRelease,createUpdater,updatePrompt} = require('../electron/updates.cjs');
const repo='example/example-app';
const expected=Buffer.from('sample-zip');
const digest='sha256:'+crypto.createHash('sha256').update(expected).digest('hex');
function metadata() {
  return {tag_name:'v2.0.14',draft:false,prerelease:false,
    assets:[{name:'HEXSHIFT-2.0.14-win-x64.zip',state:'uploaded',size:expected.length,digest,id:123}]};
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
  async function unpack(exe,zip,asset,target,version){
    assert.deepEqual(fs.readFileSync(zip),expected);
    for(const file of ['HEXSHIFT.exe','resources/app/electron/main.cjs','resources/app/dist/index.html',
      'resources/engine/HEXSHIFT.Engine.exe','resources/engine/runtime/HEXSHIFT.Trainer.dll',
      'resources/engine/runtime/HEXSHIFT.Native.dll','resources/ExtractUpdate.exe']){
      const name=path.join(target,file);
      fs.mkdirSync(path.dirname(name),{recursive:true}); fs.writeFileSync(name,'fixture');
    }
    fs.writeFileSync(path.join(target,'resources/app/package.json'),JSON.stringify({
      version,name:'hexshift-desktop',main:'electron/main.cjs',updateRepository:opts.identity || repo}));
  }
  const updater=createUpdater({directory,installed:'2.0.13',repo,enabled:true,get,unpack,
    ask:async dialog=>{dialogs.push(dialog);return opts.consent===true;},
    notify:s=>events.push(s.status),...opts.overrides});
  const read=(name='current.version')=>fs.readFileSync(path.join(root,name),'utf8').trim();
  return {updater,requests,events,dialogs,root,read,directory};
}
test('stable numeric versions, trusted repository and asset format',()=>{
  assert.ok(newer('2.0.10','2.0.9'));
  assert.ok(!newer('2.0.10','2.0.10'));
  assert.ok(!newer('1.90.10','2.0.10'));
  for(const invalid of ['2.0','2.0.10-beta','2.0.000','999999.0.0','2.0.0/'])assert.throws(()=>newer(invalid,'1.0.0'));
  for(const invalid of ['../repo','https://github.com/a/b','a/b?x=1','a/b/c','user/repo.git'])assert.ok(!validRepo(invalid));
  for(const flag of ['draft','prerelease']) assert.equal(selectRelease({...metadata(),[flag]:true},'1.0.0'),null);
  for(const change of [{name:'other.zip'},{digest:null},{size:0},{size:1e10},{id:-1},{state:'open'}]){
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
test('approved download staged once, switch on shutdown, old version retained',async t=>{
  const {updater,requests,dialogs,read,events,directory,root}=fixture(t,{consent:true});
  const [a,b]=await Promise.all([updater.check(),updater.check()]);
  assert.equal(a.status,'ready');assert.equal(b.status,'ready');
  assert.equal(read(),'electron-2.0.13');assert.equal(dialogs.length,1);
  assert.equal(requests.length,3);
  assert.deepEqual(events,['checking','available','downloading','ready']);
  await updater.check(); assert.equal(dialogs.length,1);
  assert.equal(await updater.close(),true);
  assert.equal(read(),'electron-2.0.14');assert.equal(read('current.version.previous'),'electron-2.0.13');
  assert.ok(fs.existsSync(directory));assert.ok(fs.existsSync(path.join(root,read(),'HEXSHIFT.exe')));
  assert.equal(await updater.close(),false);
});
test('network, identity, hash, length and redirect errors leave the install unchanged',async t=>{
  for(const bad of [{identity:'someone/else'},{bytes:Buffer.from('damagedzip')},{bytes:Buffer.alloc(3)},{bytes:Buffer.alloc(20)},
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
test('a changed marker or occupied directory blocks activation',async t=>{
  for(const moved of [true,false]){
    const {updater,root,read}=fixture(t,{consent:true});
    assert.equal((await updater.check()).status,'ready');
    if(moved) fs.writeFileSync(path.join(root,'current.version'),'new-install');
    else fs.mkdirSync(path.join(root,'electron-2.0.14'));
    await assert.rejects(updater.close());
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
