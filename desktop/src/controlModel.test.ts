import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionId,nextSessions,pushEvent,savedEffects,setMembership} from './controlModel';
import type {Snapshot} from './model';
import {connectionStatus,endPlayLabel,playLabel,playReady} from './play/labels';
import {pendingReviewId} from './modes/saved';

function fixture():Snapshot{
  const base = {game:'eu5' as const,mode:'external',status:'active',min:0,max:100,ready:true,enabled:false,value:50,
    label:'영향',group:'지속 기능',pinned:false,step:1,unitScale:1,hint:''};
  return {game:'eu5',processId:7,country:'KOR',offline:true,connected:true,
    busy:false,scanning:false,processRunning:true,status:'연결됨',message:'',
    settings:{savedModes:{A:38,B:0,C:7,D:1,E:9,F:12,G:6,H:3,I:101},pins:[],sound:false,toasts:false,
      hotkeys:true,gameHotkeys:true,paths:{}},
    features:[
      {...base,id:'A',kind:'modifier'}, {...base,id:'B',kind:'toggle'}, {...base,id:'C',kind:'number'},
      {...base,id:'D',kind:'action'}, {...base,id:'E',kind:'modifier',mode:'internal'},
      {...base,id:'F',kind:'modifier',game:'eu4'}, {...base,id:'G',kind:'modifier',status:'experimental-validation-hold'},
      {...base,id:'H',kind:'modifier',enabled:true},{...base,id:'I',kind:'modifier'}
    ]
  };
}
test('Play becomes active only when a supported control in the selected game is ready',()=>{
  const s=fixture();
  assert.equal(playLabel({...s,connected:false},null),'플레이');
  assert.equal(playLabel({...s,connected:false,processRunning:false,processId:0},null),'플레이');
  for(const phase of ['checking','loading','connecting'] as const)
    assert.equal(playLabel(s,{game:s.game,auto:true,source:'steam',phase}),'로딩 중');
  assert.equal(playLabel({...s,scanning:true},null),'로딩 중');
  const pending={...s,features:s.features.filter(f=>['E','F','G'].includes(f.id))};
  assert.equal(playLabel(pending,null),'로딩 중');
  assert.deepEqual(connectionStatus(pending,null),{ready:false,label:'연결 중'});
  assert.equal(playReady({...s,offline:false}),false);
  assert.equal(playReady({...s,processId:0}),false);
  assert.equal(playReady({...s,processRunning:false}),false);
  assert.equal(playReady({...s,features:s.features.map(f=>({...f,game:'eu4'}))}),false);
  assert.deepEqual(connectionStatus(s,null),{ready:true,label:'연결됨'});
  assert.equal(playReady({...s,features:s.features.map(f=>({...f,ready:false}))}),false);
  assert.equal(playLabel(s,null),'플레이 중');
  assert.equal(playReady(s),true);
});
test('a partial game connection counts only active external rows of the current game',()=>{
  const state=fixture();
  state.buildProfile={steamBuild:'27086590',resourceIds:['A']};
  state.features[1].ready=false;
  assert.equal(connectionStatus(state,null).label,'연결됨 5/7');
  assert.equal(playLabel(state,null),'플레이 중');
  state.features=state.features.filter(f=>f.ready && f.status!=='experimental-validation-hold');
  assert.equal(connectionStatus(state,null).label,'연결됨');
});
test('only an eligible partial connection offers a session-scoped link retry',()=>{
  const state=fixture();
  state.canRetryLink=true;
  state.features=Array.from({length:57},(_,i)=>({...state.features[0],id:String(i),ready:i<13}));
  const target={game:'eu5',processId:7,country:'KOR'};
  assert.deepEqual(connectionStatus(state,null),{ready:true,label:'연결됨 13/57',retry:target});
  for (const change of [
    {connected:false},{offline:false},{processRunning:false},{country:''},{processId:0},
    {scanning:true},{resuming:true},{busy:true},{canRetryLink:false},
    {features:state.features.map(f=>({...f,ready:true}))},
    {features:state.features.map(f=>({...f,ready:false}))}
  ]) assert.equal(connectionStatus({...state,...change},null).retry,undefined);
  assert.equal(connectionStatus(state,{game:'eu5',phase:'connecting',source:'steam',auto:true}).retry,undefined);
  state.game='eu4';
  state.features=state.features.map(f=>({...f,game:'eu4'}));
  assert.deepEqual(connectionStatus(state,null).retry,{...target,game:'eu4'});
});
test('a pending same-session recovery retains review history but grants no restore or play access',()=>{
  const active=fixture();
  const previous=connectionId(active);
  const pending={...active,connected:false,scanning:true,resuming:true,country:''};
  assert.equal(playReady(pending),false);
  assert.equal(playLabel(pending,null),'재연결 중');
  assert.equal(endPlayLabel(pending,null),'재연결 취소');
  assert.deepEqual(connectionStatus(pending,null),{ready:false,label:'재연결 중'});
  assert.equal(connectionId(pending),'');
  assert.ok(savedEffects(pending).every(row=>!row.available));
  assert.equal(pendingReviewId(pending,previous),connectionId(active));
  assert.equal(pendingReviewId({...pending,resuming:false,country:'KOR'},previous),previous);
  for(const change of [
    {processId:4},{country:'FRA'},{game:'eu4' as const},{scanning:false,resuming:false},
    {offline:false},{processRunning:false}
  ]) assert.equal(pendingReviewId({...pending,...change},previous),'');
  assert.equal(pendingReviewId(null,previous),'');
});
test('saved list shows the applied value independently of the current draft',()=>{
  const state=fixture();
  assert.deepEqual(savedEffects(state).map(v=>[v.feature.id,v.value,v.available]),[['A',38,true],['B',0,true],['H',3,false]]);
  state.features[0].ready=false;
  assert.deepEqual(savedEffects(state).filter(v=>v.available).map(v=>v.feature.id),['B']);
  state.settings.savedModes=null;
  assert.deepEqual(savedEffects(state),[]);
  assert.deepEqual(savedEffects(null),[]);
});
test('targeted modifiers never restore an old scalar in any scope',()=>{
  const state=fixture();
  state.settings.savedModes={...state.settings.savedModes,control_cap:125};
  const cap={...state.features[0],id:'control_cap',max:200,targets:['지도에서 선택','국가 전체'],targetIndex:0};
  state.features.push(cap);
  for(const index of [0,1]){
    cap.targetIndex=index;
    assert.deepEqual(savedEffects(state).map(row=>row.feature.id),['A','B','H']);
    assert.equal(state.settings.savedModes.control_cap,125);
  }
});
test('review can never offer to restore in a missing or different session',()=>{
  const state=fixture();
  assert.equal(connectionId(state),'eu5/7/KOR');
  for (const partial of [{offline:false},{country:''},{processId:0},{connected:false}])
    assert.ok(savedEffects({...state,...partial}).every(v=>!v.available));
  assert.notEqual(connectionId(state),connectionId({...state,country:'FRA'}));
  assert.notEqual(connectionId(state),connectionId({...state,processId:42}));
  assert.equal(connectionId({...state,connected:false}),'');
});
test('per-game toggles and in-memory histories are scoped and bounded',()=>{
  assert.deepEqual(setMembership(['eu4','eu5'],'eu4'),['eu5']);
  assert.deepEqual(setMembership(['eu5'],'eu4'),['eu5','eu4']);
  const s=nextSessions([],'eu5',100);
  assert.equal(nextSessions(s,'eu5',200),s);
  assert.deepEqual(nextSessions(s,null,300),[{game:'eu5',start:100,end:300}]);
  assert.equal(nextSessions(Array(25).fill({game:'eu5',start:0,end:10}),'eu4',400).length,20);
  const event={heading:'A',message:'B',error:false,time:0};
  assert.equal(pushEvent([event],{...event,time:100}).length,1);
  assert.equal(pushEvent(Array(30).fill(event),{...event,time:2000}).length,30);
});
