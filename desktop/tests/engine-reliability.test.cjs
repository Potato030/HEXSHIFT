'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter, once } = require('node:events');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { EngineClient } = require('../electron/engine-client.cjs');
const { EngineState } = require('../electron/engine-state.cjs');
const { registerEngine } = require('../electron/engine-ipc.cjs');
const { appendLog } = require('../electron/local-log.cjs');

const fixture = [
  'const rl=require("node:readline").createInterface({input:process.stdin});',
  'const send=v=>console.log(JSON.stringify(v));',
  'const data={game:"eu4",features:[{game:"eu4",id:"test",value:1}]};',
  'send({event:"state",version:1,data});',
  'rl.on("line",line=>{const q=JSON.parse(line);',
  'if(q.method==="crash")return process.exit(7);',
  'if(q.method==="shutdown")return setTimeout(()=>{send({id:q.id,ok:true});setTimeout(()=>process.exit(0),20)},30);',
  'if(q.method==="gap")send({event:"statePatch",version:7,data:{changes:{busy:true},rows:[]}});',
  'send({id:q.id,ok:true,result:data});',
  'if(q.method==="snapshot")send({event:"state",version:8,data});',
  '});',
].join('\n');

function localEngine(t) {
  const c = new EngineClient(process.execPath, ['-e', fixture]);
  t.after(() => c.shutdown());
  return c;
}

function routes(engine) {
  const all = {}, states = [], messages = [], ticks = [];
  registerEngine({
    handle: (name, fn) => { all[name] = fn; },
    setState: state => states.push(state),
    broadcast: event => messages.push(event),
    showNotice: () => {},
    engine, log: () => {},
    playSession: { clear() {}, status: () => true, tick: () => ticks.push(true) },
  });
  return { request: all['engine:request'], states, messages, ticks };
}

test('heartbeat drives pending play without repaint; an old reply cannot overwrite a newer event', async () => {
  const engine = new EventEmitter();
  const { request, states, messages, ticks } = routes(engine);
  engine.request = async () => {
    engine.emit('event', { event: 'state', data: { revision: 3, game: 'eu5', features: [] } });
    return { revision: 2, game: 'eu4', features: [] };
  };
  await request('snapshot', {});
  engine.emit('event', { event: 'heartbeat', version: 1 });
  assert.deepEqual(states.map(x => x.game), ['eu5']);
  assert.equal(ticks.length, 2);
  assert.equal(messages.length, 1);
});

test('apply only contiguous patches and retain unchanged rows', () => {
  const state = new EngineState();
  const a = { game: 'eu4', id: 'a' }, b = { game: 'eu4', id: 'b' };
  const data = { features: [a, b], game: 'eu4', connected: false };
  const patch = { event: 'statePatch', version: 2, data: {
    changes: { connected: true }, rows: [{ index: 1, value: { ...b, ready: true } }],
  } };
  assert.equal(state.accept(patch), false);
  assert.equal(state.accept({ event: 'state', version: 1, data }), true);
  assert.equal(state.accept(patch), true);
  assert.equal(state.value.features[0], a);
  assert.equal(state.value.features[1].ready, true);
  assert.equal(b.ready, undefined);
  assert.equal(state.value.connected, true);
  assert.equal(state.accept({ event: 'heartbeat', version: 2 }), true);
  assert.equal(state.accept({ ...patch, version: 4 }), false);
  assert.equal(state.accept({ ...patch, version: 3, data: { changes: {}, rows: [{ index: 1, value: a }] } }), false);
  assert.equal(state.version, 2);
});

test('missing patch requests a baseline without replaying a mutating command', async t => {
  const engine = localEngine(t);
  await once(engine, 'event');
  const restored = once(engine, 'event');
  await engine.request('gap');
  const [event] = await restored;
  assert.equal(event.event, 'state');
  assert.equal(engine.state.version, 8);
  assert.equal(engine.sequence, 2);
});

test('only explicit snapshot retry restarts an exited engine, without duplicating listeners', async t => {
  const engine = localEngine(t);
  const { request, states } = routes(engine);
  const before = await request('snapshot', {});
  const old = engine.process;
  await assert.rejects(engine.request('crash'), /7/);
  assert.equal(states.at(-1), null);
  await assert.rejects(request('setValue', { id: 'test', value: 1 }), /연결되지/);
  assert.equal(engine.process, old);
  const [first, second] = await Promise.all([request('snapshot', {}), request('snapshot', {})]);
  assert.notEqual(engine.process, old);
  assert.ok(first.revision > before.revision && second.revision > first.revision);
  assert.equal(engine.listenerCount('event'), 1);
  assert.equal(engine.closed, false);
});

test('shutdown is shared, allows the full drain budget and awaits process exit', async t => {
  const engine = localEngine(t);
  const errors = [];
  engine.on('event', e => { if (e.event === 'engineError') errors.push(e); });
  const orig = engine.request.bind(engine);
  let calls = 0;
  engine.request = (method, params, timeout) => {
    assert.equal(method, 'shutdown');
    assert.ok(timeout > 40000);
    calls++;
    return orig(method, params, timeout);
  };
  const pending = engine.shutdown();
  assert.equal(engine.shutdown(), pending);
  await pending;
  await engine.shutdown();
  assert.equal(calls, 1);
  assert.equal(engine.closed, true);
  assert.deepEqual(errors, []);
});

test('desktop logging retains one bounded previous file even after an old oversized log', t => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hexshift-logs-'));
  t.after(() => fs.rmSync(folder, { force: true, recursive: true }));
  const file = path.join(folder, 'desktop.log'), cap = 1024 * 1024;
  fs.writeFileSync(file, ('a'.repeat(256) + '\n').repeat(9000));
  for (let i = 0; i < 75; i++) appendLog(folder, '한'.repeat(17000));
  assert.deepEqual(fs.readdirSync(folder).sort(), ['desktop.log', 'desktop.log.1']);
  for (const f of [file, file + '.1']) {
    assert.ok(fs.statSync(f).size <= cap);
    assert.ok(!fs.readFileSync(f, 'utf8').includes('\uFFFD'));
  }
});
