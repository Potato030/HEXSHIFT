import test from 'node:test';
import assert from 'node:assert/strict';
import {connectionId,nextSessions,pushEvent,savedEffects,setMembership} from './controlModel';
import type {Snapshot} from './model';

function fixture():Snapshot{
  const base = {game:'eu5' as const,mode:'external',status:'active',min:0,max:100,ready:true,enabled:false,value:50,
    label:'영향',group:'지속 기능',pinned:false,step:1,unitScale:1,hint:''};
  return {game:'eu5',processId:7,country:'KOR',offline:true,connected:true,
    busy:false,scanning:false,processRunning:true,status:'연결됨',message:'',
    settings:{savedModes:{A:38,B:0,C:7,D:1,E:9,F:12,G:6,H:3,I:101},pins:[],sound:false,toasts:false,
      hotkeys:true,gameHotkeys:true,eu5Path:'',eldenPath:''},
    features:[
      {...base,id:'A',kind:'modifier'}, {...base,id:'B',kind:'toggle'}, {...base,id:'C',kind:'number'},
      {...base,id:'D',kind:'action'}, {...base,id:'E',kind:'modifier',mode:'internal'},
      {...base,id:'F',kind:'modifier',game:'eu4'}, {...base,id:'G',kind:'modifier',status:'experimental-validation-hold'},
      {...base,id:'H',kind:'modifier',enabled:true},{...base,id:'I',kind:'modifier'}
    ]
  };
}
test('saved list shows the applied value independently of the current draft',()=>{
  const state=fixture();
  assert.deepEqual(savedEffects(state).map(v=>[v.feature.id,v.value,v.available]),[['A',38,true],['B',0,true],['H',3,false]]);
  state.features[0].ready=false;
  assert.deepEqual(savedEffects(state).filter(v=>v.available).map(v=>v.feature.id),['B']);
  state.settings.savedModes=null;
  assert.deepEqual(savedEffects(state),[]);
  assert.deepEqual(savedEffects(null),[]);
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
