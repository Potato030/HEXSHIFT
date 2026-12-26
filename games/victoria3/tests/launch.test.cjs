'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { assistedLaunch } = require('../../../desktop/electron/assisted-launch.cjs');
const { createPlaySession } = require('../../../desktop/electron/play-session.cjs');
const { games } = require('../../../desktop/electron/game-catalog.cjs');

const game = 'victoria3';
const target = 'D:\\SteamLibrary\\steamapps\\common\\Victoria 3\\binaries\\victoria3.exe';
const args = ['-debug_mode', '-userdir=C:/Users/Tester/내 문서/Paradox Interactive/Victoria 3/HEXSHIFT'];

test('Victoria 3 prepares a single delayed launch with the isolated profile as one argument', async () => {
  assert.equal(games[game].assistedLaunch, true);
  const calls = [];
  const start = (file, argv, options) => {
    calls.push({ file, argv, options });
    const child = new EventEmitter();
    child.unref = () => { child.released = true; };
    queueMicrotask(() => child.emit('spawn'));
    return child;
  };
  const request = async (name, p) => {
    assert.equal(name, 'prepareGameLaunch');
    assert.deepEqual(p, { game });
    return { args };
  };
  for (const local of [false, true]) {
    const count = calls.length;
    const launch = await assistedLaunch(game, target, local, { request }, async () => 'C:\\Steam', start);
    assert.equal(calls.length, count);
    await launch();
    assert.equal(calls.length, count + 1);
    const { file, argv, options } = calls.at(-1);
    assert.equal(file, local ? target : 'C:\\Steam\\steam.exe');
    assert.deepEqual(argv, local ? args : ['-applaunch', '529340', ...args]);
    assert.equal(options.shell, false);
    assert.equal(options.detached, true);
  }
});

test('Launch hooks reject other games, missing executables, malformed plans and spawn errors', async () => {
  const fail = () => assert.fail('unexpected launch');
  const engine = { request: fail };
  await assert.rejects(assistedLaunch('eu5', target, true, engine, fail, fail));
  await assert.rejects(assistedLaunch(game, null, true, engine, fail, fail));
  await assert.rejects(assistedLaunch(game, target + '.bat', true, engine, fail, fail));
  for (const plan of [null, [], ['x'], ['-x\n'], ['-x"'], [1]]) {
    await assert.rejects(assistedLaunch(game, target, true, { request: async () => ({ args: plan }) }, fail, fail));
  }
  const start = () => {
    const child = new EventEmitter();
    queueMicrotask(() => child.emit('error', Error('fake spawn failure')));
    return child;
  };
  const launch = await assistedLaunch(game, target, true, { request: async () => ({ args }) }, fail, start);
  await assert.rejects(launch(), /설치 위치/);
});

test('A running Victoria 3 is never restarted, including when it appears while preparing', async () => {
  for (const running of [true, false]) {
    let now = 1;
    const snapshot = { game, processRunning: running, processId: running ? 77 : 0, offline: true };
    const phases = [], requests = [];
    const session = createPlaySession({
      now: () => now,
      state: () => snapshot,
      checkProcess: async () => ({ ...snapshot }),
      prepareLaunch: async (id, source, valid, auto) => {
        assert.equal(running, false);
        assert.equal(id, game);
        assert.equal(source, 'steam');
        assert.ok(auto && valid());
        Object.assign(snapshot, { processRunning: true, processId: 77 });
        return () => assert.fail('launched a second Victoria 3');
      },
      request: async (method, p) => {
        assert.equal(method, 'connectWhenReady');
        assert.deepEqual(p, { game, processId: 77 });
        requests.push(method);
        return requests.length === 1 ? { waiting: true } : { connected: true };
      },
      progress: s => phases.push(s?.phase ?? 'done'),
      notice: assert.fail,
    });
    await session.start(game, 'steam', true);
    for (let i = 0; i < 4 && session.status(); i++) {
      now += 9000;
      await session.tick();
    }
    assert.ok(phases.includes('loading'));
    assert.equal(requests.length, 2);
    assert.equal(session.status(), null);
  }
});
