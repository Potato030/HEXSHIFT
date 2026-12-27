'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { assistedLaunch } = require('../../../desktop/electron/assisted-launch.cjs');
const { createPlaySession } = require('../../../desktop/electron/play-session.cjs');
const { games } = require('../../../desktop/electron/game-catalog.cjs');
const { validateRequest } = require('../../../desktop/electron/protocol.cjs');
const game = 'eu5';
test('target selection carries a game, feature and bounded numeric index only', () => {
  const choice = { game, id: 'institution_progress', index: 18 };
  assert.deepEqual(validateRequest('setTarget', choice).params, choice);
  for (const index of [undefined, null, '1', -1, 0.5, 64, Infinity, NaN])
    assert.throws(() => validateRequest('setTarget', { ...choice, index }));
  for (const extra of [{game: undefined}, {id: ''}, {id: ' '}, {target: 'other'}, {script: 'run'}])
    assert.throws(() => validateRequest('setTarget', { ...choice, ...extra }));
});
test('EU5 control scope requests cannot replay a previously captured map site', () => {
  for (const index of [0, 1]) {
    const scope = { game, id: 'control_cap', index };
    assert.deepEqual(validateRequest('setTarget', scope).params, scope);
    for (const extra of [{ location: 'fushun_liaoyang' }, { siteId: 9658 }, { owner: 'KOR' }, { controller: 'KOR' }])
      assert.throws(() => validateRequest('setTarget', { ...scope, ...extra }));
  }
  const restore = { game, id: 'control_cap', processId: 77, country: 'KOR' };
  assert.throws(() => validateRequest('restoreSavedMode', { ...restore, location: 'fushun_liaoyang' }));
});
const target = 'D:\\SteamLibrary\\steamapps\\common\\Europa Universalis V\\binaries\\eu5.exe';

test('EU5 requires no registered mod, file picker, or renderer script entry point', () => {
  assert.equal(games[game].assistedLaunch, true);
  assert.equal(games[game].tool, undefined);
  assert.equal(games[game].modFolder, undefined);
  for (const action of ['installLink', 'openBook', 'run', 'hello', 'A10'])
    assert.throws(() => validateRequest('moduleAction', { game, action }));
  assert.throws(() => validateRequest('prepareGameLaunch', { game }));
});

test('EU5 passes debug mode only to the new Steam or local process', async () => {
  const engine = { request: async (method, params) => {
    assert.equal(method, 'prepareGameLaunch');
    assert.deepEqual(params, { game });
    return { args: ['--debug_mode'] };
  } };
  for (const local of [true, false]) {
    const calls = [];
    const start = (file, argv, options) => {
      calls.push({ file, argv, options });
      const child = new EventEmitter();
      child.unref = () => {};
      queueMicrotask(() => child.emit('spawn'));
      return child;
    };
    const launch = await assistedLaunch(game, target, local, engine, async () => 'C:\\Steam', start);
    assert.deepEqual(calls, []);
    await launch();
    assert.equal(calls.length, 1);
    const [{ file, argv, options }] = calls;
    assert.equal(file, local ? target : 'C:\\Steam\\steam.exe');
    assert.deepEqual(argv, local ? ['--debug_mode'] : ['-applaunch', '3450310', '--debug_mode']);
    assert.equal(options.shell, false);
  }
});

test('a waiting EU5 connection cleans up when cancelled or timed out, and never restarts a game', async () => {
  for (const end of ['cancel', 'timeout', 'ready']) {
    let clock = 0;
    const snapshot = { game, processRunning: true, processId: 77, offline: true };
    const commands = [], notices = [];
    const session = createPlaySession({
      now: () => clock,
      state: () => snapshot,
      checkProcess: async () => ({ ...snapshot }),
      prepareLaunch: () => assert.fail('second launch'),
      notice: m => notices.push(m),
      progress() {},
      request: async (method, p) => {
        commands.push(method);
        if (method === 'disconnect') return {};
        assert.equal(method, 'connectWhenReady');
        assert.deepEqual(p, { game, processId: 77 });
        return commands.length === 1 ? { waiting: true } : { connected: true };
      },
    });
    await session.start(game, 'steam', true);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(session.status().phase, 'loading');
    if (end === 'cancel') await session.cancel();
    else {
      clock = end === 'timeout' ? 600001 : 10000;
      await session.tick();
    }
    assert.equal(session.status(), null);
    assert.deepEqual(commands, ['connectWhenReady', end === 'ready' ? 'connectWhenReady' : 'disconnect']);
    assert.equal(notices.length, end === 'timeout' ? 1 : 0);
  }
});
