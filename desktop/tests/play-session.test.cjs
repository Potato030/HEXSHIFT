const test=require('node:test');
const assert=require('node:assert/strict');
const {createPlaySession}=require('../electron/play-session.cjs');

function fixture(change={},handlers={}){
  const state={game:'eu5',offline:true,processId:0,processRunning:false,busy:false,connected:false,scanning:false,...change};
  const events=[],errors=[],requests=[],launches=[];
  let time=1000;
  const session=createPlaySession({
    state:()=>state,progress:value=>events.push(value),notice:e=>errors.push(e),now:()=>time,
    launch:async(g,s,active)=>{if(active())launches.push([g,s]);},
    request:async(method,params)=>{requests.push({method,...params});return {waiting:true};},
    ...handlers
  });
  async function tick(ms=750,patch={}){time+=ms;Object.assign(state,patch);await session.tick();}
  return {session,state,events,errors,requests,launches,tick};
}
test('Steam starts once and waits through launcher and save load before attachment',async()=>{
  const {session,errors,requests,launches,tick}=fixture();
  await session.start('eu5','steam',true);
  await assert.rejects(session.start('eu5','steam',true));
  await tick(60000);
  assert.equal(session.status().phase,'launcher');
  assert.equal(requests.length,0);
  await tick(1,{processRunning:true,processId:8});
  assert.equal(session.status().phase,'loading');
  await tick(2500);
  assert.deepEqual(requests,[{method:'connectWhenReady',game:'eu5',processId:8}]);
  await tick(1000);assert.equal(requests.length,1);
  await tick(1600);assert.equal(requests.length,2);
  await tick(5000,{connected:true});
  assert.equal(session.status(),null);
  await tick(5000,{connected:false});
  assert.equal(requests.length,2);
  assert.deepEqual(launches,[['eu5','steam']]);
  assert.deepEqual(errors,[]);
});
test('EU4 requires a confirmed single-player session even when already running',async()=>{
  const {session,tick,requests,launches}=fixture({game:'eu4',processId:8,processRunning:true,offline:false});
  await session.start('eu4','steam',true);
  assert.equal(session.status().phase,'confirm');
  await tick(10000);
  assert.equal(requests.length,0);
  assert.equal(launches.length,0);
  await tick(10,{offline:true});
  assert.equal(requests.length,1);
  await tick(20,{offline:false});
  assert.equal(session.status(),null);
});
test('plain launch or unsupported title cannot call the engine',async()=>{
  for(const game of ['eu4','eu5','elden']){
    const {session,tick,requests,launches}=fixture({game,offline:false});
    await session.start(game,'steam',game==='elden');
    await tick(12000,{processRunning:true,processId:100});
    await tick(12000);
    assert.equal(requests.length,0);
    assert.equal(launches.length,1);
    assert.equal(session.status(),null);
  }
});
test('never attach after timeout, cancellation, selection change or process replacement',async()=>{
  for(const action of ['timeout','cancel','switch','quit','replace']){
    const {session,tick,requests}=fixture();
    await session.start('eu5','steam',true);
    await tick(0,{processRunning:true,processId:10});
    if(action==='timeout')await tick(610000);
    if(action==='cancel')await session.cancel();
    if(action==='switch')await tick(0,{game:'eu4'});
    if(action==='quit')await tick(0,{processRunning:false,processId:0});
    if(action==='replace')await tick(0,{processId:11});
    await tick(10000);
    assert.equal(requests.length,0,action);
    assert.equal(session.status(),null,action);
  }
});
test('cancelling while resolving Steam paths prevents late launch',async()=>{
  let release,opened=false;
  const {session}=fixture({},{
    launch:async(_g,_s,active)=>{await new Promise(resolve=>release=resolve);if(active())opened=true;}
  });
  const job=session.start('eu5','steam',true);
  await session.cancel();
  release();await job;
  assert.equal(opened,false);
  assert.equal(session.status(),null);
});
test('do not retry access, version or launch failures',async()=>{
  const {session,errors,tick}=fixture({},{request:async()=>{throw Error('unsupported build');}});
  await session.start('eu5','local',true);
  await tick(1,{processRunning:true,processId:117});
  await tick(5000);await tick(10000);
  assert.deepEqual(errors,['unsupported build']);
  assert.equal(session.status(),null);
  const bad=fixture({},{launch:async()=>{throw Error('no steam');}});
  await assert.rejects(bad.session.start('eu5','steam',true),/no steam/);
  assert.equal(bad.session.status(),null);
});
test('no duplicate attachment during scanning, cancellation drains the active request',async()=>{
  let resolveProbe;
  const calls=[];
  const {session,tick}=fixture({},{
    request:async method=>{calls.push(method);if(method==='connectWhenReady')return new Promise(resolve=>resolveProbe=resolve);}
  });
  await session.start('eu5','steam',true);
  await tick(0,{processRunning:true,processId:9,scanning:true});
  await tick(4000);assert.deepEqual(calls,[]);
  const attempt=tick(1,{scanning:false});
  await tick(10000);
  assert.deepEqual(calls,['connectWhenReady']);
  await session.cancel();
  resolveProbe({connected:true});await attempt;
  assert.deepEqual(calls,['connectWhenReady','disconnect']);
  assert.equal(session.status(),null);
});
test('refuses malformed sources, non-selected games, connected and busy sessions',async()=>{
  const {session,state,launches}=fixture();
  for(const args of [['eu4','steam',true],['eu5','other',true],['eu5','steam',1]])
    await assert.rejects(session.start(...args));
  state.connected=true;await assert.rejects(session.start('eu5','steam',true));
  state.connected=false;state.busy=true;await assert.rejects(session.start('eu5','steam',true));
  assert.equal(launches.length,0);
});
