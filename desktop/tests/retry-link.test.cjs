const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { registerEngine } = require('../electron/engine-ipc.cjs');
const { validateRequest } = require('../electron/protocol.cjs');

const target = { game: 'eu5', processId: 42, country: 'KOR' };

test('retryLink accepts only a trainer and an exact session reference', () => {
  for (const params of [
    {}, { game: 'eu5', country: 'KOR' }, { game: 'eu5', processId: 1 },
    { processId: 1, country: 'KOR' }, { ...target, game: 'unknown' },
    { ...target, country: ' ' }, { ...target, country: 42 }, { ...target, processId: 0 },
    { ...target, processId: 1.5 }, { ...target, processId: '42' },
    { ...target, source: 'steam' }, { ...target, id: 'A1', value: 100 }
  ]) assert.throws(() => validateRequest('retryLink', params));
  assert.deepEqual(validateRequest('retryLink', target), { method: 'retryLink', params: target });
});

test('retryLink never starts a launcher, restarts the engine or competes with Play', async () => {
  let playing = true, request;
  const engine = new EventEmitter();
  const calls = [];
  engine.request = async (method, params) => calls.push({ method, params });
  engine.restart = assert.fail;
  registerEngine({
    engine,
    handle: (name, callback) => { if (name === 'engine:request') request = callback; },
    playSession: { status: () => playing, cancel: assert.fail, tick: assert.fail },
    broadcast: assert.fail, showNotice: assert.fail, log: assert.fail, setState: assert.fail,
  });
  await assert.rejects(request('retryLink', target), /자동 연결/);
  assert.deepEqual(calls, []);
  playing = false;
  await request('retryLink', target);
  assert.deepEqual(calls, [{ method: 'retryLink', params: target }]);
});
