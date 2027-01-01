'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { registerModePresets } = require('../electron/mode-ipc.cjs');
const { validateRequest, PUBLIC_METHODS } = require('../electron/protocol.cjs');
const { createModeCodec } = require('../electron/mode-codec.cjs');
const { signingService, temporaryModeRoot } = require('./mode-fixture.cjs');

const game = 'eu5';
const preset = (name, values) => ({ name, game, values });
const food = preset('보급', { A11: 25 });

function snapshot() {
  const feature = (id, appliedValue, props = {}) => ({
    id, mode: 'external', game, kind: 'modifier', min: 0, max: 100, enabled: true, ready: true,
    appliedValue, value: appliedValue, ...props,
  });
  return {
    game, processId: 77, country: 'KOR', connected: true, offline: true, processRunning: true,
    scanning: false, resuming: false,
    settings: { savedModes: { A10: 0, A11: 50, literacy_gain: 0.5, A1: 5, control_cap: 20 } },
    features: [
      feature('A10', 1, { kind: 'toggle', max: 1 }),
      feature('A11', 25, { value: 90 }),
      feature('literacy_gain', null, { enabled: false, value: 0.7 }),
      feature('A1', 5, { kind: 'number' }),
      feature('control_cap', 20, { targets: ['지도에서 선택'] }),
      feature('other', 1, { game: 'eu4' }),
      feature('internal', 1, { mode: 'internal' }),
    ],
  };
}

function register(root) {
  const handlers = new Map();
  const folder = path.join(root, 'HEXSHIFT', 'Europa Universalis V');
  const mainWindow = {};
  const ctx = {
    state: snapshot(), folder, handlers, calls: [], closing: false, dialogs: [], opened: [], logs: [],
    pick: () => null,
    invoke: (method, ...args) => handlers.get('modes:' + method)(...args),
  };
  const hooks = registerModePresets({
    app: { getPath(name) { assert.equal(name, 'documents'); return root; } },
    handle(name, fn) { assert.ok(!handlers.has(name)); handlers.set(name, fn); },
    state: () => ctx.state, engine: { request: signingService(ctx.calls) },
    log: message => ctx.logs.push(message),
    closing: () => ctx.closing, mainWindow,
    dialog: {
      async showOpenDialog(win, options) {
        assert.equal(win, mainWindow);
        assert.equal(options.defaultPath, folder);
        assert.deepEqual(options.properties, ['openFile']);
        ctx.dialogs.push(options.filters[0].extensions[0]);
        const file = await ctx.pick();
        return file ? { canceled: false, filePaths: [file] } : { canceled: true, filePaths: [] };
      },
    },
    shell: {
      async openPath(file) { ctx.opened.push(file); return ctx.shellError || ''; },
    },
  });
  return Object.assign(ctx, hooks);
}

test('preset channels keep signing private and accept only a numeric restore for a session', async t => {
  const { handlers } = register(await temporaryModeRoot(t));
  assert.deepEqual([...handlers.keys()].sort(), [
    'modes:folder', 'modes:import', 'modes:list', 'modes:open', 'modes:save',
  ]);
  assert.equal(PUBLIC_METHODS.has('modeSign'), false);
  assert.throws(() => validateRequest('modeSign', { payload: 'AA==' }));
  const method = 'restorePresetMode';
  const params = { game, id: 'A11', processId: 77, country: 'KOR', value: 25 };
  assert.deepEqual(validateRequest(method, params), { method, params });
  assert.throws(() => validateRequest('restoreSavedMode', params));
  for (const change of [
    { game: 'unknown' }, { game: 'elden' }, { id: ' ' }, { country: '' }, { processId: 0 },
    { processId: 2.5 }, { processId: '77' }, { value: undefined }, { value: false }, { value: '25' },
    { value: NaN }, { value: Infinity }, { targetIndex: 1 }, { path: 'x' },
  ]) assert.throws(() => validateRequest(method, { ...params, ...change }));
});

test('exports use the selected applied values or remembered values, ignoring draft edits', async t => {
  const ctx = register(await temporaryModeRoot(t));
  const before = structuredClone(ctx.state);
  const active = preset('활성', { A10: 1, A11: 25 });
  assert.deepEqual(await ctx.invoke('save', active, 'active'), active);
  assert.deepEqual(await ctx.invoke('open', game, active.name), active);
  assert.deepEqual(ctx.state, before);
  ctx.state.connected = false;
  const saved = preset('기억', { A10: 0, literacy_gain: 0.5 });
  assert.deepEqual(await ctx.invoke('save', saved, 'saved'), saved);
  assert.deepEqual(await ctx.invoke('open', game, saved.name), saved);
  assert.equal((await ctx.invoke('list', game)).presets.length, 2);
  assert.deepEqual(ctx.dialogs, []);
  assert.deepEqual(ctx.state.settings, before.settings);
});

test('invalid sources, one-shots, targeted, disabled, foreign and stale values never reach the codec', async t => {
  const ctx = register(await temporaryModeRoot(t));
  for (const [source, values] of [
    ['active', { A11: 90 }], ['active', { A11: 50 }], ['saved', { A11: 25 }],
    ['active', { A1: 5 }], ['saved', { control_cap: 20 }], ['active', { control_cap: 20 }],
    ['active', { literacy_gain: 0.7 }], ['active', { other: 1 }], ['active', { internal: 1 }],
    ['active', { A10: 1, unknown: 2 }], ['saved', { A1: 5 }], ['saved', {}], ['saved', []],
    ['unknown', { A10: 1 }], [{ file: '보급' }, { A11: 25 }],
  ]) await assert.rejects(ctx.invoke('save', preset('검사', values), source));
  for (const n of [0, 101, '20', null]) {
    ctx.state.settings.savedModes.A11 = n;
    await assert.rejects(ctx.invoke('save', preset('범위', { A11: n }), 'saved'));
  }
  for (const change of [{ offline: false }, { connected: false }, { scanning: true }, { resuming: true }]) {
    ctx.state = { ...snapshot(), ...change };
    await assert.rejects(ctx.invoke('save', food, 'active'));
  }
  assert.deepEqual(ctx.calls, []);
  assert.deepEqual(ctx.dialogs, []);
  assert.deepEqual((await ctx.invoke('list', game)).presets, []);
});

test('canceled pickers and a closing or changed game do not create any presets', async t => {
  const ctx = register(await temporaryModeRoot(t));
  assert.equal(await ctx.invoke('import', game), null);
  assert.deepEqual(ctx.dialogs, ['hxm']);
  await assert.rejects(ctx.invoke('open', 'eu4', food.name));
  await assert.rejects(ctx.invoke('import', 'eu4'));
  await assert.rejects(ctx.invoke('save', { ...food, game: 'eu4' }, 'active'));
  ctx.state.game = 'elden';
  await assert.rejects(ctx.invoke('list', 'elden'));
  ctx.state = snapshot();
  ctx.closing = true;
  await assert.rejects(ctx.invoke('list', game));
  assert.deepEqual(ctx.dialogs, ['hxm']);
  assert.deepEqual(ctx.calls, []);
  assert.deepEqual(await fs.readdir(ctx.folder), []);
});

test('opening a folder requires the current game and always uses its catalog title', async t => {
  const root = await temporaryModeRoot(t);
  const ctx = register(root);
  for (const id of [undefined, null, 'eu4', '../eu5', 'steam_1', 'elden', { path: root }])
    await assert.rejects(ctx.invoke('folder', id));
  assert.deepEqual(await fs.readdir(root), []);
  await ctx.invoke('folder', game);
  assert.deepEqual(ctx.opened, [ctx.folder]);
  ctx.state.game = 'victoria3';
  await ctx.invoke('folder', 'victoria3');
  assert.deepEqual(ctx.opened, [ctx.folder, path.join(root, 'HEXSHIFT', 'Victoria 3')]);
  ctx.shellError = 'unavailable';
  await assert.rejects(ctx.invoke('folder', 'victoria3'), /열 수 없습니다/);
  ctx.closing = true;
  await assert.rejects(ctx.invoke('folder', 'victoria3'));
  assert.equal(ctx.opened.length, 3);
});

test('preview and one-shot games can open only their own folder before connecting', async t => {
  const root = await temporaryModeRoot(t);
  const ctx = register(root);
  ctx.state.connected = false;
  ctx.state.processRunning = false;
  ctx.state.features = ctx.state.features.filter(f => f.game === game);
  ctx.state.features.push({ game: 'eu4', id: 'ducats', mode: 'external', kind: 'number' });
  for (const [id, title] of [['elden', 'ELDEN RING'], ['eu4', 'Europa Universalis IV']]) {
    ctx.state.game = id;
    await assert.rejects(ctx.invoke('folder', game), /현재 게임/);
    await assert.rejects(ctx.invoke('list', id), /지속 기능/);
    await assert.rejects(ctx.invoke('open', id, food.name), /지속 기능/);
    await assert.rejects(ctx.invoke('import', id), /지속 기능/);
    await assert.rejects(ctx.invoke('save', { ...food, game: id }, 'saved'), /지속 기능/);
    await ctx.invoke('folder', id);
    assert.equal(ctx.opened.at(-1), path.join(root, 'HEXSHIFT', title));
  }
  assert.equal(ctx.opened.length, 2);
  assert.deepEqual(ctx.dialogs, []);
  assert.deepEqual(ctx.calls, []);
});

test('folder IPC never treats a library title, path or unknown snapshot ID as catalog selection', async t => {
  const root = await temporaryModeRoot(t);
  const ctx = register(root);
  ctx.onLibrary([{ id: 'steam_100', title: 'ELDEN RING' }]);
  for (const id of ['steam_100', 'ELDEN RING', '../elden', 'constructor', undefined]) {
    ctx.state.game = id;
    await assert.rejects(ctx.invoke('folder', id), /현재 게임/);
  }
  assert.deepEqual(await fs.readdir(root), []);
  assert.deepEqual(ctx.opened, []);
});

test('startup, library discovery and passive preset lists never create game folders', async t => {
  const root = await temporaryModeRoot(t);
  const ctx = register(root);
  ctx.onLibrary([
    { id: 'steam_100', title: 'Cities: Skylines' },
    { id: 'steam_200', title: 'Unplayed' },
    { id: 'steam_300', title: 'Europa Universalis V' },
  ]);
  assert.deepEqual(await ctx.invoke('list', game), { presets: [], invalid: 0 });
  assert.deepEqual(await fs.readdir(root), []);
  await ctx.onPlayed('steam_100');
  const base = path.join(root, 'HEXSHIFT');
  assert.deepEqual(await fs.readdir(base), ['Cities： Skylines']);
  await ctx.onPlayed(game);
  await ctx.onPlayed(game);
  await ctx.onPlayed('steam_300');
  assert.deepEqual((await fs.readdir(base)).sort(), [
    'Cities： Skylines', 'Europa Universalis V', 'Europa Universalis V [steam_300]',
  ]);
  assert.deepEqual(ctx.opened, []);
  assert.deepEqual(ctx.logs, []);
  assert.deepEqual(ctx.calls, []);
});

test('a blocked Documents folder cannot turn a successful Play into an error', async t => {
  const root = await temporaryModeRoot(t);
  const file = path.join(root, 'HEXSHIFT');
  await fs.writeFile(file, 'original');
  const ctx = register(root);
  await ctx.onPlayed(game);
  assert.equal(ctx.logs.length, 1);
  await assert.rejects(ctx.invoke('folder', game));
  assert.deepEqual(ctx.opened, []);
  assert.equal(await fs.readFile(file, 'utf8'), 'original');
});

test('an asynchronous folder lookup never opens the previous game after switching', async t => {
  const ctx = register(await temporaryModeRoot(t));
  for (const id of [game, 'elden']) {
    ctx.state.game = id;
    const opening = ctx.invoke('folder', id);
    ctx.state.game = 'eu4';
    await assert.rejects(opening, /현재 게임/);
  }
  assert.deepEqual(ctx.opened, []);
});

test('a single file can be imported by another PC without key setup or calling its engine', async t => {
  const root = await temporaryModeRoot(t);
  const first = register(path.join(root, 'first'));
  const second = register(path.join(root, 'second'));
  assert.deepEqual(await first.invoke('save', food, 'active'), food);
  assert.deepEqual(first.calls, ['modeSign']);
  assert.deepEqual(first.dialogs, []);
  assert.deepEqual(await fs.readdir(first.folder), ['보급.hxm']);
  const source = path.join(first.folder, '보급.hxm');
  second.pick = () => source;
  assert.deepEqual(await second.invoke('import', game), food);
  assert.deepEqual(await second.invoke('open', game, food.name), food);
  assert.deepEqual(await second.invoke('list', game), { presets: [food], invalid: 0 });
  assert.deepEqual(await fs.readFile(path.join(second.folder, '보급.hxm')), await fs.readFile(source));
  assert.deepEqual(second.calls, []);
  assert.deepEqual(second.dialogs, ['hxm']);
});

test('imports recheck the selected game and reject files without a supported persistent effect', async t => {
  const root = await temporaryModeRoot(t);
  const ctx = register(path.join(root, 'desktop'));
  const file = path.join(root, '외부.hxm');
  const codec = createModeCodec(signingService());
  const make = (game, values) => codec.encode({ format: 'HEXSHIFT', version: 1, game, values });
  ctx.pick = () => file;
  for (const values of [{ A1: 5 }, { control_cap: 1 }, { A10: 2 }, { A11: 101 }, { other: 1 }]) {
    await fs.writeFile(file, await make(game, values));
    await assert.rejects(ctx.invoke('import', game));
  }
  await fs.writeFile(file, await make('eu4', { A11: 25 }));
  await assert.rejects(ctx.invoke('import', game));
  await fs.writeFile(file, await make(game, { A11: 25 }));
  ctx.pick = () => { ctx.state = { ...ctx.state, game: 'eu4' }; return file; };
  await assert.rejects(ctx.invoke('import', game));
  assert.deepEqual(await fs.readdir(ctx.folder), []);
});
