const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { EventEmitter } = require('node:events');
const { games, knownGame, isTrainer, canonicalGameId } = require('../electron/game-catalog.cjs');
const { normalize } = require('../electron/preferences.cjs');
const { registerGameTools } = require('../electron/game-tools.cjs');
const { registerEngine } = require('../electron/engine-ipc.cjs');
const { createPlaySession } = require('../electron/play-session.cjs');

test('promoting a Steam game preserves a single favorite and per-game visibility', () => {
  for (const [id, game] of Object.entries(games)) {
    const legacy = 'steam_' + game.steamId;
    assert.equal(knownGame(id), true);
    assert.equal(knownGame(legacy), false);
    assert.equal(canonicalGameId(legacy), id);
    const data = normalize({ favorites: [legacy, id], hiddenGames: [legacy], hiddenArt: [legacy] });
    for (const key of ['favorites', 'hiddenGames', 'hiddenArt']) assert.deepEqual(data[key], [id]);
    assert.deepEqual(normalize(data), data);
  }
  assert.equal(canonicalGameId('steam_90000001'), 'steam_90000001');
  for (const name of ['constructor', '__proto__', null, {}, ['eu5']]) assert.equal(knownGame(name), false);
});

test('tools are scoped to the selected game and accept no filesystem input', async (t) => {
  const root = fs.mkdtempSync(path.join(require('node:os').tmpdir(), 'hexshift-tools-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const calls = {},
    opened = [];
  let selected = 'eu5';
  registerGameTools({
    profileRoot: root,
    handle: (name, f) => {
      calls[name] = f;
    },
    app: {
      getPath: (name) => {
        assert.equal(name, 'documents');
        return root;
      },
    },
    shell: {
      openPath: async (folder) => {
        opened.push(folder);
        return '';
      },
    },
    state: () => ({ game: selected }),
  });
  const use = calls['game:tool'];
  await assert.rejects(use('eu5', 'mods'), /현재 게임에 없는 메뉴/);
  selected = 'victoria3';
  await assert.rejects(use(selected, 'mods'), /폴더가 없습니다/);
  selected = 'eu5';
  for (const params of [
    ['elden', 'mods'],
    ['eu4', 'leaders'],
    ['eu5', 'leaders'],
    ['unknown', 'mods'],
    ['eu5', '../other'],
  ])
    await assert.rejects(use(...params));
  assert.deepEqual(fs.readdirSync(root), []);
  for (const [id, game] of Object.entries(games)) {
    selected = id;
    if (game.tool !== 'mods') {
      await assert.rejects(use(id, 'mods'));
      continue;
    }
    const target = path.join(root, ...game.modFolder);
    fs.mkdirSync(target, { recursive: true });
    await use(id, 'mods', 'ignored path');
    assert.equal(opened.at(-1), target);
  }
  assert.equal(opened.length, Object.values(games).filter((item) => item.tool === 'mods').length);
});

test('preview modules can launch but never request a connection', async () => {
  for (const id of Object.keys(games).filter((key) => !isTrainer(key))) {
    const s = { game: id, offline: true, processRunning: false, processId: 0 },
      requests = [];
    const play = createPlaySession({
      state: () => s,
      checkProcess: async () => ({ ...s }),
      prepareLaunch: async (game, source) => async () => requests.push([game, source]),
      request: async () => {
        throw Error('unexpected engine command');
      },
      notice: assert.fail,
      progress: () => {},
    });
    await play.start(id, 'steam', true);
    assert.equal(play.status().auto, false);
    s.processId = 123;
    s.processRunning = true;
    await play.tick();
    assert.equal(play.status(), null);
    assert.deepEqual(requests, [[id, 'steam']]);
  }
});

test('engine IPC cancels pending launches before switching games, rejects private commands', async () => {
  const engine = new EventEmitter(),
    calls = [],
    routes = {};
  engine.request = async (method, params) => {
    calls.push(method);
    return { game: params.game, features: [] };
  };
  registerEngine({
    engine,
    handle: (name, fn) => {
      routes[name] = fn;
    },
    broadcast: () => {},
    showNotice: () => {},
    log: () => {},
    setState: (s) => calls.push(s?.game ?? null),
    playSession: {
      status: () => true,
      cancel: async () => calls.push('cancel'),
      clear: () => calls.push('clear'),
      tick: () => {},
    },
  });
  const request = routes['engine:request'];
  for (const method of ['setGamePath', 'shutdown', 'checkGameProcess', 'connectWhenReady', 'connect'])
    await assert.rejects(request(method, {}));
  assert.deepEqual(calls, []);
  await request('selectGame', { game: 'eu4' });
  engine.emit('event', { event: 'engineError', data: {} });
  assert.deepEqual(calls, ['cancel', 'selectGame', 'eu4', 'clear', null]);
});

test('disabled recording neither registers video IPC nor offers a screen source', () => {
  const { recordingEnabled, configureRecording } = require('../electron/desktop-features.cjs');
  assert.equal(recordingEnabled, false);
  let capture;
  const win = {
    webContents: {
      session: {
        setDisplayMediaRequestHandler(handler) {
          capture = handler;
        },
      },
    },
  };
  assert.equal(
    configureRecording({ win, handle: assert.fail, desktopCapturer: { getSources: assert.fail } }),
    null
  );
  let result;
  capture({ videoRequested: true, userGesture: true }, (value) => {
    result = value;
  });
  assert.equal(result, null);
});
