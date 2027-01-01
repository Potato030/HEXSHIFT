const test=require('node:test');
const assert=require('node:assert/strict');
const {createPlaySession}=require('../electron/play-session.cjs');

function fixture(change={},handlers={}){
  const state={game:'eu5',offline:true,processId:0,processRunning:false,busy:false,connected:false,scanning:false,...change};
  const events=[],errors=[],requests=[],launches=[],checks=[],played=[];
  let time=1000;
  const session=createPlaySession({
    state:()=>state,progress:value=>events.push(value),notice:e=>errors.push(e),now:()=>time,
    checkProcess:async game=>{checks.push(game);return {...state};},
    prepareLaunch:async(g,s)=>async()=>{launches.push([g,s]);},
    request:async(method,params)=>{requests.push({method,...params});return {waiting:true};},
    ...handlers
  });
  session.onPlayed=game=>played.push(game);
  async function tick(ms=750,patch={}){time+=ms;Object.assign(state,patch);await session.tick();}
  return {session,state,events,errors,requests,launches,checks,played,tick};
}
test('only a confirmed game or successful launch prepares a folder, without delaying Play',async()=>{
  const active=fixture({processRunning:true,processId:45});
  await active.session.start('eu5','steam',true);
  assert.deepEqual(active.played,['eu5']);
  const live=fixture();
  live.session.onPlayed=game=>{live.played.push(game);return new Promise(()=>{});};
  await live.session.start('eu5','local',false);
  assert.deepEqual(live.played,['eu5']);
  const failed=fixture({},{prepareLaunch:async()=>async()=>{throw Error('failed');}});
  await assert.rejects(failed.session.start('eu5','steam',true));
  assert.deepEqual(failed.played,[]);
});
test('Steam starts once and waits through launcher and save load before attachment',async()=>{
  const {session,errors,requests,launches,tick,checks}=fixture();
  await session.start('eu5','steam',true);
  assert.deepEqual(checks,['eu5','eu5']);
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
test('every trainer uses the live process, never a cached launcher decision',async()=>{
  const {games,isTrainer}=require('../electron/game-catalog.cjs');
  for(const game of Object.keys(games).filter(isTrainer))for(const source of ['steam','local']){
    const {session,requests,events}=fixture({game},{
      checkProcess:async()=>({game,processRunning:true,processId:42,offline:true}),
      prepareLaunch:assert.fail
    });
    await session.start(game,source,true);
    assert.deepEqual(requests,[{method:'connectWhenReady',game,processId:42}]);
    assert.ok(!events.some(e=>e?.phase==='opening'||e?.phase==='launcher'));
  }
});
test('a game starting during launcher lookup is attached without opening it twice',async()=>{
  for(const source of ['steam','local']){
    let running=false;
    const {session,requests}=fixture({},{
      checkProcess:async()=>({game:'eu5',offline:true,processRunning:running,processId:running?73:0}),
      prepareLaunch:async()=>{running=true;return assert.fail;}
    });
    await session.start('eu5',source,true);
    assert.deepEqual(requests,[{method:'connectWhenReady',game:'eu5',processId:73}]);
  }
});
test('a stale running snapshot does not suppress a real launch',async()=>{
  const {session,requests,launches}=fixture({processRunning:true,processId:17},{
    checkProcess:async()=>({game:'eu5',processRunning:false,processId:0,offline:true}),
  });
  await session.start('eu5','steam',true);
  assert.equal(session.status().phase,'launcher');
  assert.deepEqual(launches,[['eu5','steam']]);
  assert.equal(requests.length,0);
});
test('heartbeat during the final launch check cannot connect after cancellation or a game switch',async()=>{
  for(const action of ['cancel','switch','timeout']){
    let checked=0,resume;
    const {session,state,tick,requests,launches,played}=fixture({},{
      checkProcess:async()=>++checked===1?{...state}:new Promise(resolve=>resume=resolve)
    });
    const started=session.start('eu5','steam',true);
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(checked,2);
    await tick(1,{processRunning:true,processId:77});
    assert.equal(session.status().phase,'checking');
    if(action==='cancel')await session.cancel();
    if(action==='switch')await tick(1,{game:'eu4'});
    if(action==='timeout')await tick(610000);
    resume({...state,game:'eu5'});
    await started;
    assert.equal(session.status(),null);
    assert.equal(requests.length+launches.length,0,action);
    assert.deepEqual(played,[],action);
  }
});
test('a live game needs no launch source and a failed recheck never opens a path',async()=>{
  for(const failure of [false,true]){
    let checked=0;
    const {session,state,requests}=fixture({},{
      checkProcess:async()=>{
        if(++checked===1)return {...state};
        if(failure)throw Error('cannot verify process');
        return {...state,processRunning:true,processId:94};
      },
      prepareLaunch:async()=>failure?assert.fail:null
    });
    const start=session.start('eu5','local',true);
    if(failure){
      await assert.rejects(start,/cannot verify process/);
      assert.equal(session.status(),null);
      assert.deepEqual(requests,[]);
    }else{
      assert.equal(await start,undefined);
      assert.deepEqual(requests,[{method:'connectWhenReady',game:'eu5',processId:94}]);
    }
  }
});
test('a canceled, ambiguous or failed process check can never launch or attach',async()=>{
  let release;
  const held=fixture({},{checkProcess:()=>new Promise(r=>release=r)});
  const start=held.session.start('eu5','steam',true);
  assert.equal(held.session.status().phase,'checking');
  await assert.rejects(held.session.start('eu5','steam',true));
  await held.session.cancel();
  release(held.state);await start;
  assert.equal(held.session.status(),null);
  assert.equal(held.launches.length+held.requests.length,0);
  for(const checkProcess of [async()=>{throw Error('ambiguous');},async()=>null,
    async()=>({game:'eu5',processRunning:true,processId:0}),async()=>({game:'eu4',processRunning:false,processId:0})]){
    const t=fixture({},{checkProcess});
    await assert.rejects(t.session.start('eu5','steam',true));
    assert.equal(t.session.status(),null);
    assert.equal(t.launches.length+t.requests.length,0);
  }
});
test('source selection and launch-only requests never attach to an existing game',async()=>{
  const missing=fixture({},{prepareLaunch:async()=>null});
  assert.equal(await missing.session.start('eu5','steam',true),'source');
  assert.equal(missing.session.status(),null);
  assert.deepEqual(missing.played,[]);
  const plain=fixture({processRunning:true,processId:21});
  await plain.session.start('eu5','local',false);
  assert.equal(plain.launches.length+plain.requests.length,0);
  assert.deepEqual(plain.played,['eu5']);
  assert.equal(plain.session.status(),null);
});
test('a single Play connects every trainer with new preferences, before or after launch',async()=>{
  const {games,isTrainer}=require('../electron/game-catalog.cjs');
  for(const game of Object.keys(games).filter(isTrainer))for(const live of [false,true]){
    const calls=[];
    const {session,state,tick,launches,events}=fixture(
      {game,offline:false,processId:live?8:0,processRunning:live},
      {request:async(method,params)=>{
        calls.push({method,...params});
        if(method==='setPreferences')return Object.assign(state,params);
        return {connected:true};
      }}
    );
    await session.start(game,'steam',true);
    if(!live){
      assert.equal(session.status().phase,'launcher');
      assert.deepEqual(calls,[]);
      await tick(1000,{processRunning:true,processId:8});
      await tick(3000);
    }
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(calls,[
      {method:'setPreferences',offline:true},
      {method:'connectWhenReady',game,processId:8}
    ]);
    assert.equal(launches.length,live?0:1);
    assert.ok(!events.some(e=>e?.phase==='confirm'));
    assert.equal(session.status(),null);
  }
});
test('cancel or process replacement during Play preparation blocks any late attachment',async()=>{
  for(const cancel of [true,false]){
    let resolve;
    const calls=[];
    const {session,state,errors}=fixture({game:'eu4',processId:12,processRunning:true,offline:false},{
      request:async method=>{
        calls.push(method);
        if(method==='setPreferences')return new Promise(r=>resolve=r);
      }
    });
    await session.start('eu4','steam',true);
    if(cancel)await session.cancel();
    resolve({...state,offline:true,processId:cancel?12:13});
    await new Promise(done=>setImmediate(done));
    assert.deepEqual(calls,cancel?['setPreferences','disconnect']:['setPreferences']);
    assert.equal(errors.length,cancel?0:1);
    assert.equal(session.status(),null);
  }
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
    prepareLaunch:async()=>{await new Promise(resolve=>release=resolve);return async()=>{opened=true;};}
  });
  const job=session.start('eu5','steam',true);
  await new Promise(resolve=>setImmediate(resolve));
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
  const bad=fixture({},{prepareLaunch:async()=>{throw Error('no steam');}});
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
