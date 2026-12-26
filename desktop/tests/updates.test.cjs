const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const {newer,validRepo,selectRelease,createUpdater} = require('../electron/updates.cjs');
const repo='example/example-app';
const expected=Buffer.alloc(4096,65);
const digest='sha256:'+crypto.createHash('sha256').update(expected).digest('hex');
function metadata() {
  return {tag_name:'v2.0.14',draft:false,prerelease:false,
    assets:[{name:'HEXSHIFT-Setup.exe',state:'uploaded',size:expected.length,digest,id:123}]};
}
function fixture(t,opts={}){
  const parent=fs.mkdtempSync(path.join(os.tmpdir(),'update-test-'));
  t.after(()=>fs.rmSync(parent,{recursive:true,force:true,maxRetries:5}));
  const root=path.join(parent,opts.folder || 'HEXSHIFT 설치');
  const directory=root;
  fs.mkdirSync(path.join(root,'resources','bin'),{recursive:true});
  fs.writeFileSync(path.join(root,'current.version'),'2.0.13\r\n');
  fs.writeFileSync(path.join(root,'HEXSHIFT.exe'),'application');
  const requests=[],events=[],exits=[];
  async function get(url,params){
    requests.push(url);
    if(url.endsWith('/latest'))return opts.meta ? opts.meta() : Response.json(metadata());
    if(url.endsWith('/assets/123'))return new Response(null,{status:302,headers:{location:opts.location || 'https://release-assets.githubusercontent.com/sample'}});
    return new Response(opts.bytes||expected);
  }
  const launches=[],checks=[];
  async function verify(exe,file,asset,version){
    checks.push(file);
    assert.equal(exe,path.join(root,'resources','bin','ExtractUpdate.exe'));
    assert.equal(path.basename(file),'HEXSHIFT-Setup.exe');
    assert.equal(version,'2.0.14');
    assert.equal(asset.hash,digest.slice(7));
    assert.deepEqual(fs.readFileSync(file),expected);
    if(opts.wrongProduct) throw Error('Unexpected setup identity');
  }
  async function launch(file,args){launches.push({file,args});}
  const updater=createUpdater({directory,installed:'2.0.13',repo,enabled:true,get,verify,launch,
    onLaunched:()=>exits.push(launches.length),
    notify:s=>events.push(s.status),...opts.overrides});
  const read=(name='current.version')=>fs.readFileSync(path.join(root,name),'utf8').trim();
  return {updater,launches,checks,requests,events,exits,root,read,directory};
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
test('a fresh offer requires explicit approval and can be declined without a download',async t=>{
  const {updater,requests,exits,read}=fixture(t);
  const [a,b]=await Promise.all([updater.check(),updater.check()]);
  assert.equal(a.status,'available');
  assert.equal(a.offerId,b.offerId);
  assert.equal(a.total,expected.length);
  assert.equal(typeof a.offerId,'string');
  assert.equal((await updater.respond('unrelated',true)).status,'available');
  assert.equal((await updater.respond(a.offerId,1)).status,'available');
  assert.equal((await updater.respond(a.offerId,false)).status,'deferred');
  assert.deepEqual(requests,['https://api.github.com/repos/'+repo+'/releases/latest']);
  const next=await updater.check();
  assert.notEqual(next.offerId,a.offerId);
  assert.equal((await updater.respond(a.offerId,true)).status,'available');
  updater.close();
  await updater.respond(next.offerId,true);
  assert.equal(requests.length,2);
  assert.deepEqual(exits,[]);
  assert.equal(read(),'2.0.13');
});

test('one click verifies twice, starts setup once and requests automatic close without a second action',async t=>{
  const {updater,requests,read,events,directory,root,launches,checks,exits}=fixture(t);
  const {offerId}=await updater.check();
  assert.equal(launches.length,0);
  const [a]=await Promise.all([updater.respond(offerId,true),updater.respond(offerId,true)]);
  assert.equal(a.status,'installing');
  assert.equal(read(),'2.0.13');
  assert.equal(requests.length,3);
  assert.deepEqual(events,['checking','available','downloading','downloading','verifying','installing']);
  assert.deepEqual(exits,[1]);
  assert.ok(fs.existsSync(directory));
  assert.deepEqual(checks,[checks[0],checks[0]]);
  assert.deepEqual(launches,[{file:checks[0],args:['/SILENT','/SP-','/NORESTART','/DIR='+root,'/WAITPID='+process.pid]}]);
  await updater.check();
  updater.close();
  assert.equal(launches.length,1);
  assert.ok(fs.existsSync(checks[0]));
});

test('network, identity, hash, length and redirect errors leave the app running',async t=>{
  for(const bad of [{wrongProduct:true},{bytes:Buffer.alloc(4096)},{bytes:Buffer.alloc(3)},{bytes:Buffer.alloc(4097)},
    {location:'http://release-assets.githubusercontent.com/x'},{location:'https://evil.example.org/x'},
    {meta:()=>new Response(null,{status:403})},{meta:()=>{throw Error('offline');}}]){
    const {updater,read,root,exits,launches}=fixture(t,bad);
    const state=await updater.check();
    if(state.offerId) await updater.respond(state.offerId,true);
    assert.equal(updater.status().status,'error');
    assert.equal(read(),'2.0.13');
    assert.equal(fs.readdirSync(root).length,3);
    assert.deepEqual(exits,[]);assert.deepEqual(launches,[]);
  }
});

test('missing release, equal or older install candidate never prompts',async t=>{
  for(const tag of ['v2.0.12','v2.0.13',null]){
    const {updater,exits}=fixture(t,{meta:()=>tag?Response.json({...metadata(),tag_name:tag}):new Response(null,{status:404})});
    assert.equal((await updater.check()).status,tag?'current':'unavailable');
    assert.equal(exits.length,0);
  }
});
test('development build, unset repo and invalid launch marker skip the network',async t=>{
  for(const overrides of [{enabled:false},{repo:''},{}]){
    const {updater,requests,root}=fixture(t,{overrides});
    if(!Object.keys(overrides).length)fs.writeFileSync(path.join(root,'current.version'),'other');
    await updater.check();assert.equal(requests.length,0);
  }
});
test('changed install marker or tampered installer blocks activation before closing',async t=>{
  for(const moved of [true,false]){
    let checks=0;
    const {updater,root,read,launches,exits}=fixture(t,{overrides:{verify:async(exe,file)=>{
      assert.deepEqual(fs.readFileSync(file),expected);
      if(++checks===1) {
        if(moved) fs.writeFileSync(path.join(root,'current.version'),'new-install');
        else fs.writeFileSync(file,'changed');
      }
    }}});
    const {offerId}=await updater.check();
    assert.equal((await updater.respond(offerId,true)).status,'error');
    assert.equal(launches.length,0);assert.equal(exits.length,0);
    assert.equal(fs.readdirSync(root).length,3);
    assert.equal(read(),moved?'new-install':'2.0.13');
  }
});
test('cancel only the active download, remove partial files and allow a new check',async t=>{
  let cancel=false;
  const {updater,root,launches,exits}=fixture(t,{overrides:{notify:s=>{
    if(s.status==='downloading' && !cancel){
      cancel=true;
      void updater.respond('wrong-id',false);
      void updater.respond(s.offerId,false);
    }
  }}});
  const {offerId}=await updater.check();
  assert.equal((await updater.respond(offerId,true)).status,'deferred');
  assert.equal(fs.readdirSync(root).length,3);
  assert.equal(launches.length,0);assert.equal(exits.length,0);
  const retry=await updater.check();
  assert.notEqual(retry.offerId,offerId);
  assert.equal((await updater.respond(retry.offerId,true)).status,'installing');
});
test('closing during verification cannot trigger an install',async t=>{
  const {updater,root,launches,exits}=fixture(t,{overrides:{verify:async()=>updater.close()}});
  const {offerId}=await updater.check();
  await updater.respond(offerId,true);
  assert.equal(fs.readdirSync(root).length,3);
  assert.equal(launches.length,0);assert.equal(exits.length,0);
});
test('failed launch keeps the app usable and removes the staged installer',async t=>{
  const {updater,checks,read,exits}=fixture(t,{overrides:{launch:async()=>{throw Error('launch failed');}}});
  const {offerId}=await updater.check();
  const state=await updater.respond(offerId,true);
  assert.equal(state.status,'error');assert.equal(state.showError,true);
  assert.equal(read(),'2.0.13');assert.ok(!fs.existsSync(checks[0]));
  assert.equal(exits.length,0);
  assert.equal((await updater.check()).status,'available');
});
test('the executable directory owns the marker, staging and setup even for a custom install path',async t=>{
  for(const folder of ['bin','electron-2.0.13','HEXSHIFT']){
    const {updater,root,launches}=fixture(t,{folder});
    fs.writeFileSync(path.join(root,'..','current.version'),'2.0.12');
    const offer=await updater.check();
    assert.equal((await updater.respond(offer.offerId,true)).status,'installing');
    assert.equal(path.dirname(path.dirname(launches[0].file)),root);
    assert.ok(launches[0].args.includes('/DIR='+root));
  }
  for(const marker of ['electron-2.0.13','2.0.12','bin','']){
    const {updater,root,requests}=fixture(t);
    fs.writeFileSync(path.join(root,'..','current.version'),'2.0.13');
    fs.writeFileSync(path.join(root,'current.version'),marker);
    assert.equal((await updater.check()).status,'error');
    assert.deepEqual(requests,[]);
  }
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
