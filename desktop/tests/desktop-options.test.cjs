const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const fs=require('node:fs');
const os=require('node:os');
const {createPreferences,noticeBounds,normalize,gameExecutable}=require('../electron/preferences.cjs');
const {readStats,gameInfo,steamUri,libraryInfo,extraSteamUri,storeUri,steamExecutable,fileBuild,compatibleFile}=require('../electron/game-info.cjs');
const {validateRequest}=require('../electron/protocol.cjs');
const {matchingWindows,createVideoFile,registerRecording}=require('../electron/recording.cjs');
const {EventEmitter}=require('node:events');

function temporary(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hexshift-desktop-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}
test('version check distinguishes verified, unsupported and unavailable installations',async t=>{
  const folder=temporary(t),file=path.join(folder,'sample.exe'),profile=path.join(folder,'profile.json');
  const expected=require('node:crypto').createHash('sha256').update('fixture').digest('hex');
  const legacy={sha256:expected,support:'legacy'};
  const current={sha256:require('node:crypto').createHash('sha256').update('supported').digest('hex'),support:'resources',steamBuild:'27086590'};
  const catalog={schema:2,fields:[{id:'A1'},{id:'A5'}],profiles:[legacy,current]};
  fs.writeFileSync(profile,'\uFEFF'+JSON.stringify(catalog));
  assert.equal(await compatibleFile(file,profile),null);
  fs.writeFileSync(file,'fixture');
  assert.equal(await compatibleFile(file,profile),true);
  assert.deepEqual(await fileBuild(file,profile),{compatible:true});
  fs.writeFileSync(file,'supported');
  assert.deepEqual(await fileBuild(file,profile),{compatible:true,profile:{steamBuild:'27086590',resourceIds:['A1','A5']}});
  fs.writeFileSync(profile,JSON.stringify({...catalog,profiles:[legacy]}));
  assert.equal(await compatibleFile(file,profile),false,'old cached support decision');
  fs.writeFileSync(profile,JSON.stringify({...catalog,profiles:[current,current]}));
  assert.equal(await compatibleFile(file,profile),false,'ambiguous build');
  fs.writeFileSync(profile,JSON.stringify(catalog));
  fs.writeFileSync(file,'fixture (updated)');
  assert.equal(await compatibleFile(file,profile),false);
  fs.writeFileSync(profile,'{}');
  assert.equal(await compatibleFile(file,profile),null);
});
test('local desktop settings reject unknown fields and isolate different profiles',t=>{
  const first=temporary(t),second=temporary(t);
  const opts=createPreferences(first);
  const expected=normalize(null);
  assert.equal(opts.get().theme,'mint');
  assert.equal(opts.get().minimizeOnClose,false);
  assert.deepEqual(opts.get().hiddenArt,[]);
  assert.throws(()=>opts.patch({name:'other'}));
  assert.throws(()=>opts.patch({volume:'1'.repeat(40000)}));
  opts.patch({hiddenGames:['eu4','eu4','../bad',''],volume:130,theme:'violet',contrast:true});
  const result=createPreferences(first).get();
  assert.deepEqual(result.hiddenGames,['eu4']);
  assert.equal(result.volume,100);
  assert.equal(result.theme,'violet');
  assert.equal(result.contrast,true);
  assert.deepEqual(createPreferences(second).get(),expected);
  fs.writeFileSync(path.join(first,'desktop-options.json'),'{bad');
  assert.deepEqual(createPreferences(first).get(),expected);
  assert.deepEqual(normalize({volume:'hi',theme:'any',duration:42,hiddenArt:'all'}),expected);
});
test('toast positions respect screen origin and local path checks use exact game executables',()=>{
  const area={x:-1920,y:0,width:1920,height:1080};
  assert.equal(noticeBounds(area,'top').x,-444);
  assert.equal(noticeBounds(area,'center').y,487);
  assert.equal(noticeBounds(area,'bottom').y,950);
  assert.equal(gameExecutable('eu5','D:\\Games\\EU5.exe'),'eu5.exe');
  assert.throws(()=>gameExecutable('eu4','D:\\Games\\other.exe'));
  assert.throws(()=>gameExecutable('eu5','\\\\server\\share\\eu5.exe'));
  assert.throws(()=>gameExecutable('unknown'));
});
test('Steam lookup accepts only allowlisted app stats and installed game URIs',async t=>{
  const root=temporary(t);
  const info=await gameInfo(root);
  assert.deepEqual(info.eu4,{installed:false,minutes:null,lastPlayed:null});
  const config=['"apps"','{','"236850"','{','"Playtime"  "210"','"LastPlayed" "100"','"extra" "ignored"','}',
    '"123"','{','"Playtime" "30"','}','}'].join('\n');
  assert.deepEqual(readStats(config,new Set(['236850'])),{236850:{minutes:210,lastPlayed:100}});
  const apps=path.join(root,'steamapps'), profile=path.join(root,'userdata','17','config');
  fs.mkdirSync(apps,{recursive:true});fs.mkdirSync(profile,{recursive:true});
  fs.writeFileSync(path.join(profile,'localconfig.vdf'),config);
  fs.writeFileSync(path.join(apps,'appmanifest_236850.acf'),'"appid" "236850"\n"StateFlags" "4"\n"LastPlayed" "300"');
  fs.writeFileSync(path.join(apps,'appmanifest_3450310.acf'),'"appid" "2"\n"StateFlags" "4"');
  const found=await gameInfo(root);
  assert.deepEqual(found.eu4,{installed:true,minutes:210,lastPlayed:100});
  assert.equal(found.eu5.installed,false);
  assert.equal(steamUri('eu4',found),'steam://rungameid/236850');
  assert.throws(()=>steamUri('eu5',found));
  assert.throws(()=>steamUri('file:///other',found));
  fs.mkdirSync(path.join(root,'userdata','20'));
  assert.deepEqual((await gameInfo(root)).eu4,{installed:true,minutes:null,lastPlayed:null});
});
test('desktop IPC rejects incomplete or mismatched preference requests',()=>{
  assert.throws(()=>validateRequest('connectWhenReady',{game:'eu5',processId:15}));
  for(const name of ['prepareGameLaunch','prepareSaveFolder']){
    assert.throws(()=>validateRequest(name,{game:'eu5'}));
  }
  for(const name of ['setModeSave','setGameHotkeys']){
    assert.throws(()=>validateRequest(name,{enabled:false}));
    assert.throws(()=>validateRequest(name,{game:'eu4',enabled:'true'}));
    assert.equal(validateRequest(name,{game:'eu5',enabled:false}).method,name);
  }
  assert.throws(()=>validateRequest('resetGameSettings',{game:'eu5',section:'all'}));
  assert.throws(()=>validateRequest('restoreSavedMode',{id:'A12',game:'eu5',country:'KOR'}));
  assert.throws(()=>validateRequest('restoreSavedMode',{id:'A12',game:'eu5',country:'KOR',processId:0}));
  assert.throws(()=>validateRequest('restoreSavedMode',{id:'A12',game:'eu5',country:'KOR',processId:7,value:3}));
  assert.equal(validateRequest('restoreSavedMode',{id:'A12',game:'eu5',country:'KOR',processId:7}).method,'restoreSavedMode');
});
test('recording accepts only matching game windows and writes new WebM files',t=>{
  const dir=temporary(t);
  const target={id:'window:1',name:'Europa Universalis IV (Windows)'};
  const sources=[target,{id:'screen:3',name:target.name},{id:'window:2',name:'Browser'}];
  assert.deepEqual(matchingWindows('eu4',sources),[target]);
  assert.deepEqual(matchingWindows('eu5',sources),[]);
  assert.deepEqual(matchingWindows('elden',[{id:'window:3',name:'ELDEN RING™'}]).length,1);
  const file=path.join(dir,'sample.webm');
  const writer=createVideoFile(file);
  assert.throws(()=>writer.append(new Uint8Array([1])));
  assert.throws(()=>writer.append(new Uint8Array(4*1024*1024+1)));
  writer.append(new Uint8Array([0x1a,0x45,0xdf,0xa3]));
  writer.append(new Uint8Array([5,6]));
  assert.equal(writer.close(),file);
  assert.equal(fs.statSync(file).size,6);
  assert.throws(()=>writer.append(new Uint8Array([0])));
  assert.throws(()=>createVideoFile(file));
  assert.throws(()=>createVideoFile(file+'.exe'));
  const empty=path.join(dir,'cancel.webm');
  createVideoFile(empty).close();
  assert.equal(fs.existsSync(empty),false);
});
test('display media requires the app frame, manual gesture, video only and both dialogs',async t=>{
  let handler,ask=0;
  const ipc={};
  const dir=temporary(t),file=path.join(dir,'video.webm');
  const win=new EventEmitter(),frame={};
  win.isDestroyed=()=>false;
  win.webContents=Object.assign(new EventEmitter(),{mainFrame:frame,session:{setDisplayMediaRequestHandler:fn=>handler=fn}});
  const target={id:'window:1',name:'Europa Universalis V'};
  const dialogs={showMessageBox:async()=>{ask++;return {response:0};},showSaveDialog:async()=>{ask++;return {filePath:file};}};
  const recording=registerRecording({win,app:{getPath:()=>dir},dialog:dialogs,desktopCapturer:{getSources:async()=>[target]},
    handle:(name,fn)=>ipc[name]=fn,state:()=>({game:'eu5',processId:100,processRunning:true})});
  const request=opts=>new Promise(done=>handler({userGesture:true,videoRequested:true,frame,...opts},done));
  for(const opts of [{userGesture:false},{audioRequested:true},{videoRequested:false},{frame:{}}])
    assert.equal(await request(opts),null);
  assert.equal(ask,0);
  assert.deepEqual(await request({}),{video:target});
  assert.equal(ask,2);
  assert.equal(recording.active(),true);
  assert.equal(await request({}),null);
  ipc['video:write'](new Uint8Array([0x1a,0x45,0xdf,0xa3]));
  assert.equal(ipc['video:finish'](),file);
  assert.equal(recording.active(),false);
  dialogs.showMessageBox=async()=>({response:1});
  assert.equal(await request({}),null);
  assert.equal(recording.active(),false);
});

test('each additional catalog game declares its title, initials and genre',()=>{
  const {library:catalog}=require('../electron/game-catalog.cjs');
  for(const [id,[title,initials,genres]] of Object.entries(catalog)){
    assert.match(id,/^[1-9]\d{0,9}$/);
    assert.ok(title?.trim()&&genres?.trim());
    assert.match(initials,/^[A-Z0-9]{1,4}$/);
  }
});
test('browse cached games without conflating apps, missing titles, or supported trainers',async t=>{
  const root=temporary(t),apps=path.join(root,'steamapps'),cache=path.join(root,'appcache','librarycache','4321','a'.repeat(40));
  fs.mkdirSync(apps,{recursive:true});fs.mkdirSync(cache,{recursive:true});
  for(const [id,title] of [['4321','Local title'],['236850','EU4'],['228980','Steamworks'],['431960','Wallpaper Engine']]){
    fs.writeFileSync(path.join(apps,'appmanifest_'+id+'.acf'),'"appid" "'+id+'"\n"StateFlags" "4"\n"name" "'+title+'"\n"installdir" "example"');
  }
  const file=path.join(apps,'common','example','eu4.exe');
  fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,'');
  fs.writeFileSync(path.join(cache,'library_header.jpg'),'');
  const {extra,games}=await libraryInfo(root);
  assert.equal(games.eu4.installed,true);
  assert.equal(await steamExecutable('eu4',root),file);
  assert.ok(!extra.some(item=>['steam_236850','steam_228980','steam_431960'].includes(item.id)));
  assert.equal(extra.find(item=>item.id==='steam_255710').installed,false);
  const local=extra.find(item=>item.id==='steam_4321');
  assert.equal(local.title,'Local title');
  assert.ok(local.header.startsWith('file:')&&local.header.endsWith('library_header.jpg'));
  assert.equal(await extraSteamUri(local.id,root),'steam://rungameid/4321');
  for(const id of ['steam_236850','steam_228980','steam_255710','steam_4321/other','https://example.org','ms_jigsaw',{}])
    await assert.rejects(extraSteamUri(id,root));
  assert.match(storeUri('eu4','epic'),/^https:\/\/store\.epicgames\.com\//);
  assert.match(storeUri('eu4','gog'),/^https:\/\/www\.gog\.com\//);
  assert.equal(storeUri('steam_949230','steam'),'https://store.steampowered.com/app/949230/');
  assert.throws(()=>storeUri('steam_4321','steam'));
  assert.throws(()=>storeUri('eu4','file'));
  assert.throws(()=>storeUri('eu5','gog'));
});
test('favorite keys and display preferences persist locally across application restarts',t=>{
  const dir=temporary(t);
  fs.writeFileSync(path.join(dir,'desktop-options.json'), JSON.stringify({rememberSolo:['eu4'],favorites:['eu4','eu4','steam_123','ms_jigsaw','../other']}));
  createPreferences(dir).patch({
    libraryLayout:'grid',librarySort:'title',customFiles:{eu4:'D:\\games\\eu4.exe',eu5:'D:\\games\\other.exe'}});
  const opts=createPreferences(dir).get();
  assert.deepEqual(opts.favorites,['eu4','steam_123','ms_jigsaw']);
  assert.ok(!Object.hasOwn(opts,'rememberSolo'));
  assert.equal(opts.libraryLayout,'grid');
  assert.equal(opts.librarySort,'title');
  assert.deepEqual(opts.customFiles,{eu4:'D:\\games\\eu4.exe'});
});
