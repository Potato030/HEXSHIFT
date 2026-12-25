import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boundedValue, disconnectedSnapshot, previewEu5Build, formatValue, hotkeyFromEvent, steppedValue, visibleFeatures, type Feature, type Snapshot } from './model';
import {savedEffects} from './controlModel';

test('the resource build hides advanced controls without losing saved values or affecting the other games',()=>{
  const state={game:'eu5',connected:false,settings:{savedModes:{A12:200}},features:[
    {id:'A1',game:'eu5',status:'normal',kind:'number'},
    {id:'A12',game:'eu5',mode:'external',status:'normal',kind:'modifier',min:0,max:1000,enabled:true,ready:true},
    {id:'EU4_general',game:'eu4',status:'normal',kind:'action'}
  ]} as unknown as Snapshot;
  const profile={steamBuild:'27086590',resourceIds:['A1']};
  const limited=previewEu5Build(state,profile)!;
  assert.equal(limited.features[0],state.features[0]);
  assert.equal(limited.features[1].status,'experimental-validation-hold');
  assert.equal(limited.features[1].ready,false);
  assert.equal(limited.features[1].enabled,false);
  assert.equal(limited.features[2],state.features[2]);
  assert.deepEqual(visibleFeatures(limited.features,'eu5','supported','').map(f=>f.id),['A1']);
  assert.deepEqual(savedEffects(limited),[]);
  assert.equal(savedEffects(state)[0].value,200);
  assert.equal(previewEu5Build(state),state);
  const connected={...state,connected:true};
  assert.equal(previewEu5Build(connected,profile),connected);
  assert.equal(previewEu5Build(null,profile),null);
});

test('decimal steps stay exact and respect bounds', () => {
  const feature = { min: -100, max: 100, step: 0.1 };
  assert.equal(steppedValue(0.2, 1, feature), 0.3);
  assert.equal(steppedValue(-100, -1, feature), -100);
  assert.equal(steppedValue(100, 1, feature), 100);
  assert.equal(formatValue(0, 0.1), '0.0');
});
test('invalid input never silently becomes zero or infinity', () => {
  const feature = { min: -100, max: 100, step: 0.1 };
  for (const value of ['', ' ', '-', 'NaN', 'Infinity', '1.2.3']) assert.equal(boundedValue(value, feature), null);
  assert.equal(boundedValue('-12.3', feature), -12.3);
  assert.equal(boundedValue('9999', feature), 100);
});
test('feature filters preserve game separation, pins and test status', () => {
  const fixtures = [
    { id: 'A1', game: 'eu5', label: '두카트', group: '국가 자원', pinned: true, status: 'verified-current-build' },
    { id: 'A12', game: 'eu5', label: '식량 생산', group: '보급·국가 보정', pinned: false, status: 'experimental-memory-definition-retest' },
    { id: 'hp', game: 'elden', label: '무제한 HP', group: '플레이어', pinned: true, status: 'unverified' },
  ] as Feature[];
  assert.deepEqual(visibleFeatures(fixtures, 'eu5', 'pinned', '').map(f => f.id), ['A1']);
  assert.deepEqual(visibleFeatures(fixtures, 'eu5', 'experimental', '').map(f => f.id), ['A12']);
  assert.deepEqual(visibleFeatures(fixtures, 'eu5', 'custom', '식량').map(f => f.id), ['A12']);
  assert.deepEqual(visibleFeatures(fixtures, 'elden', 'custom', 'hp').map(f => f.id), ['hp']);
});
test('numpad key is distinct from number row and modifier restrictions remain', () => {
  const event = { code: 'Numpad8', key: '8', ctrlKey: false, altKey: false, shiftKey: false, metaKey: false };
  assert.deepEqual(hotkeyFromEvent(event), { vk: 104, mod: 0 });
  assert.equal(hotkeyFromEvent({ ...event, code: 'Digit8' }), null);
  assert.deepEqual(hotkeyFromEvent({ ...event, code: 'Digit8', ctrlKey: true }), { vk: 56, mod: 2 });
  assert.deepEqual(hotkeyFromEvent({ ...event, code: 'F8', key: 'F8', shiftKey: true }), { vk: 119, mod: 4 });
  assert.deepEqual(hotkeyFromEvent({ ...event, code: '', key: 'F8' }), { vk:119, mod:0 });
  assert.deepEqual(hotkeyFromEvent({ ...event, code: 'Unidentified', key: 'k', ctrlKey:true }), { vk:75, mod:2 });
  assert.equal(hotkeyFromEvent({ ...event, metaKey: true }), null);
});
test('engine failure removes readiness without pretending active effects were reverted', () => {
  const snapshot = { connected: true, busy: true, scanning: true, features: [{ id: 'A11', ready: true, enabled: true }] } as Snapshot;
  const next = disconnectedSnapshot(snapshot, 'engine stopped');
  assert.equal(next.connected, false);
  assert.equal(next.busy, false);
  assert.equal(next.scanning, false);
  assert.equal(next.features[0].ready, false);
  assert.equal(next.features[0].enabled, true);
  assert.equal(next.message, 'engine stopped');
  assert.equal(snapshot.features[0].ready, true);
});

test('keyboard and modifier buttons capture all eight combinations on every keypad digit', () => {
  const nav = ['Insert','End','ArrowDown','PageDown','ArrowLeft','Clear','ArrowRight','Home','ArrowUp','PageUp'];
  for(let n=0;n<10;n++) for(let mod=0;mod<8;mod++){
    const event={code:'Numpad'+n,key:String(n),ctrlKey:false,altKey:false,shiftKey:false,metaKey:false};
    const want={vk:96+n,mod};
    assert.deepEqual(hotkeyFromEvent(event,mod),want);
    assert.deepEqual(hotkeyFromEvent({...event,ctrlKey:!!(mod&2),altKey:!!(mod&1),shiftKey:!!(mod&4)}),want);
    assert.deepEqual(hotkeyFromEvent({...event,location:3,code:'',key:nav[n]},mod),want);
  }
});
