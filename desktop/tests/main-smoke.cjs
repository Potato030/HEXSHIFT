// Exercise production IPC with a private data directory and an intercepted Steam launch.
const { app, shell, dialog } = require('electron');
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict');
const root = path.resolve(__dirname, '..');
const out = path.join(root, 'test-output', 'main-' + Date.now());
fs.mkdirSync(out, { recursive: true });
const identity = require('../electron/app-identity.cjs');
const tmp = identity.appIdentity(out);
identity.appIdentity = () => tmp;
identity.migrateSettings = () => {};
app.setPath('userData', tmp.userData);
const documents = path.join(out, 'documents');
fs.mkdirSync(documents, { recursive: true });
app.setPath('documents', documents);
const { games } = require('../electron/game-catalog.cjs');
const gameInfo = require('../electron/game-info.cjs');
// A deterministic Steam library is the default. The opt-in check reads local files only.
if (process.env.HEXSHIFT_PREVIEW_LOCAL_ART !== '1') {
  const profile = JSON.parse(
    fs.readFileSync(path.join(root, '../build/desktop/resources', games.eu5.profile), 'utf8')
  );
  const facts = Object.fromEntries(
    Object.keys(games).map((key) => [key, { installed: true, minutes: null, lastPlayed: null }])
  );
  facts.eu5.compatible = true;
  facts.eu5.profile = { steamBuild: '27086590', resourceIds: profile.fields.map((f) => f.id) };
  gameInfo.libraryInfo = async () => ({ games: facts, extra: [] });
  gameInfo.gameInfo = async () => facts;
  gameInfo.steamExecutable = async () => null;
}
// Keep the library's own resolver for build compatibility, independent of
// the empty file used below to test the play handler.
require('../electron/library-ipc.cjs');
// Use a non-executable fixture even with local artwork enabled. Never pass a
// real Steam or EU5 path to a child process in this test.
const target = path.join(out, 'eu5.exe');
fs.writeFileSync(target, '');
gameInfo.steamExecutable = async () => target;
const launchAdapter = require('../electron/assisted-launch.cjs');
const { assistedLaunch } = launchAdapter;
const steamPlan = ['-applaunch', '3450310', '--debug_mode'];
launchAdapter.assistedLaunch = (id, executable, local, engine) =>
  assistedLaunch(id, executable, local, engine, async () => out, (file, argv, opts) => {
    assert.equal(file, path.win32.join(out, 'steam.exe'));
    assert.equal(opts.shell, false);
    const child = new (require('node:events').EventEmitter)();
    child.unref = () => {};
    opens.push(argv);
    queueMicrotask(() => child.emit('spawn'));
    return child;
  });
const engine = require('../electron/engine-client.cjs');
let isolated = false;
const checks = [], sessions = [], gameWrites = [];
let running = null;
engine.EngineClient = class IsolatedEngine extends engine.EngineClient {
  constructor(exe, args, options) {
    assert.equal(args.at(-1), tmp.dataRoot);
    super(exe, [...args, '--no-process-access'], options);
    isolated = true;
  }
  emit(type, event, ...rest) {
    if (running && type === 'event' && event?.event === 'state') event = { ...event, data: this.stamp(running) };
    return super.emit(type, event, ...rest);
  }
  async request(method, params, timeout) {
    if (['apply', 'setEnabled', 'restoreSavedMode'].includes(method)) gameWrites.push({ method, ...params });
    if (method === 'prepareGameLaunch') {
      assert.equal(running, null);
      assert.deepEqual(params, { game: 'eu5' });
      return { args: ['--debug_mode'] };
    }
    if (method === 'checkGameProcess') {
      checks.push(params.game);
      if (running) return running;
    }
    if (running && method === 'setPreferences') {
      const prepared = await super.request(method, params, timeout);
      running.offline = prepared.offline;
      return running;
    }
    if (running && (method === 'connectWhenReady' || method === 'disconnect')) {
      if (method === 'connectWhenReady') assert.equal(running.offline, true);
      sessions.push({ method, ...params });
      running.connected = method === 'connectWhenReady';
      for (const row of running.features)
        row.ready = running.connected && row.game === running.game && row.mode === 'external' &&
          row.status !== 'experimental-validation-hold' && running.buildProfile.resourceIds.includes(row.id);
      this.emit('event', { event: 'state', data: running });
      return running;
    }
    return super.request(method, params, timeout);
  }
};
assert.equal(app.isPackaged, false);
const opens = [];
const intercept = async (url) => {
  opens.push(url);
};
shell.openExternal = intercept;
shell.openPath = async () => {
  throw Error('No real file opens in this test');
};
assert.equal(require('electron').shell.openExternal, intercept);
dialog.showErrorBox = (heading, msg) => {
  console.error(heading, msg);
  app.exit(1);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
let tested = false;
app.on('browser-window-created', (_, win) => {
  win.show = () => {};
  win.showInactive = () => {};
  win.maximize = () => {};
  win.webContents.setBackgroundThrottling(false);
  if (tested) return;
  tested = true;
  const run = (src) => win.webContents.executeJavaScript(src);
  const until = async (expr) => {
    for (let i = 0; i < 120; i++) {
      if (await run(expr)) return;
      await wait(80);
    }
    throw Error('Timeout on ' + expr);
  };
  win.webContents.once('did-finish-load', async () => {
    try {
      await until("!!document.querySelector('[data-game=eu5]')");
      assert.equal(isolated, true);
      assert.equal(win.isVisible(), false);
      assert.equal(await run('typeof window.hexshift.video'), 'undefined');
      assert.equal(await run('typeof window.hexshift.writeVideo'), 'undefined');
      assert.equal(await run('typeof window.hexshift.finishVideo'), 'undefined');
      assert.equal(await run("!!document.querySelector('[data-trigger=camera],.rec-stop')"), false);
      assert.equal(!!require.cache[require.resolve('../electron/recording.cjs')], false);

      await run("document.querySelector('[data-game=eu5]').click()");
      const data = await run('window.hexshift.libraryInfo()');
      assert.equal(data.games.eu5.compatible, true);
      assert.equal(data.games.eu5.profile.steamBuild, '27086590');
      assert.equal(data.games.eu5.profile.resourceIds.length, 13);
      const state = await run("window.hexshift.request('snapshot')");
      const rows = state.features.filter((f) => f.game === 'eu5');
      assert.equal(rows.length, 57);
      const held = rows.length - data.games.eu5.profile.resourceIds.length;
      await until("document.querySelectorAll('[data-feature]').length===57 && !!document.querySelector('[data-feature=control_cap]')");
      assert.equal(await run("document.querySelectorAll('.view-tabs,.view-supported').length"), 0);
      const checkControls = async (ready) => {
        assert.equal(await run("document.querySelectorAll('[data-feature]').length"), rows.length);
        assert.equal(await run("document.querySelectorAll('[data-feature] .pending-tag').length"), 0);
        assert.equal(await run("document.querySelectorAll('[data-feature]:has(.hotkey-button:enabled)').length"), rows.length);
        assert.equal(await run("document.querySelectorAll('.feature-target:enabled').length"), 7);
        assert.equal(await run("document.querySelectorAll('[data-feature] .step-input input:disabled, [data-feature] .toggle-segment button:enabled').length"), 0);
        assert.equal(await run("document.querySelectorAll('[data-feature]:has(.toggle-segment) .apply-button').length"), 0);
        assert.equal(await run("document.querySelectorAll('[data-feature]:has(.step-input) .toggle-segment').length"),
          rows.filter((row) => row.kind === 'modifier').length);
        const enabled = await run("Array.from(document.querySelectorAll('[data-feature]:has(.apply-button:enabled)'),r=>r.dataset.feature)");
        assert.deepEqual(enabled.sort(), [...ready].sort());
      };
      await checkControls([]);
      // Edit an effect outside the resource-only subset through the actual IPC and isolated engine.
      await run("document.querySelector('[data-feature=control_cap] .step-input button:last-child').click()");
      await until("document.querySelector('[data-feature=control_cap] .step-input input:enabled')?.value==='126'");
      await run("(()=>{const s=document.querySelector('[data-feature=control_cap] select:enabled');s.value='1';s.dispatchEvent(new Event('change',{bubbles:true}));})()");
      await until("document.querySelector('[data-feature=control_cap] select:enabled')?.value==='1'");
      await run("document.querySelector('[data-feature=control_cap] .hotkey-button').click()");
      await until("!!document.querySelector('.pad-choices button:enabled')");
      await run("document.querySelector('.pad-choices button:nth-child(3)').click()");
      await until("!document.querySelector('.key-capture') && !!document.querySelector('[data-feature=control_cap] .hotkey-button.assigned')");
      const draft = await run("window.hexshift.request('snapshot').then(s=>s.features.find(f=>f.game==='eu5' && f.id==='control_cap'))");
      assert.equal(draft.value, 126);
      assert.equal(draft.targetIndex, 1);
      assert.equal(draft.hotkey.vk, 99);
      assert.equal(draft.enabled, false);
      await run("document.querySelectorAll('[data-feature=raise_control] .apply-button, [data-feature=control_cap] .toggle-segment button').forEach(b=>b.click())");
      assert.deepEqual(gameWrites, []);
      await run("document.querySelector('[data-feature=A1] .pin-button').click()");
      await until("!!document.querySelector('.feature-group:first-child[data-section=pinned] [data-feature=A1]')");
      assert.equal(await run("document.querySelectorAll('[data-feature=A1]').length"), 1);
      await run("document.querySelector('[data-feature=A1] .pin-button').click()");
      await until("!document.querySelector('[data-section=pinned]')");
      assert.equal(await run("document.querySelectorAll('[data-feature]').length"), rows.length);
      assert.equal(require('electron').shell.openExternal, intercept);
      assert.equal(isolated, true);
      await assert.rejects(run("window.hexshift.request('checkGameProcess',{game:'eu5'})"), /허용되지 않은 요청/);
      assert.deepEqual(checks, []);
      const gameFolder = path.join(documents, 'HEXSHIFT', games.eu5.title);
      assert.equal(fs.existsSync(gameFolder), false);
      await run("document.querySelector('.play-control .connect-button').click()");
      for (let i = 0; i < 100 && !opens.length; i++) await wait(50);
      assert.deepEqual(opens, [steamPlan]);
      for (let i = 0; i < 100 && !fs.existsSync(gameFolder); i++) await wait(25);
      assert.ok(fs.statSync(gameFolder).isDirectory());
      assert.deepEqual(checks, ['eu5', 'eu5']);
      const status = await run('window.hexshift.playStatus()');
      assert.equal(status.auto, true);
      await run('window.hexshift.cancelPlay()');
      assert.equal(await run('window.hexshift.playStatus()'), null);
      running = { ...await run("window.hexshift.request('snapshot')"),
        processRunning: true, processId: 47, offline: false, buildProfile: data.games.eu5.profile };
      for (const row of running.features)
        if (row.game === 'eu5' && !running.buildProfile.resourceIds.includes(row.id))
          row.status = 'experimental-validation-hold';
      await until("!!document.querySelector('.play-control button.connect-button:enabled')");
      await run("document.querySelector('.play-control button.connect-button').click()");
      await until("document.querySelector('.play-stage')?.innerText==='플레이 중'");
      await checkControls(running.buildProfile.resourceIds);
      await run("document.querySelector('.play-disconnect').click()");
      await until("!!document.querySelector('.play-control button.connect-button:enabled')");
      await checkControls([]);
      assert.equal(await run("document.querySelector('[data-feature=control_cap] select').value"), '1');
      assert.equal(await run("document.querySelector('[data-feature=control_cap] .step-input input').value"), '126');
      assert.deepEqual(gameWrites, []);
      assert.deepEqual(checks, ['eu5', 'eu5', 'eu5']);
      assert.deepEqual(sessions, [
        { method: 'connectWhenReady', game: 'eu5', processId: 47 },
        { method: 'disconnect' },
      ]);
      assert.equal(running.processRunning, true);
      assert.equal(running.connected, false);
      assert.deepEqual(opens, [steamPlan]);
      running = null;
      await run("window.hexshift.request('selectGame',{game:'elden'})");
      await until("document.querySelector('.game-heading h1').textContent==='ELDEN RING'");
      assert.equal(await run("document.querySelectorAll('.feature-row .pending-tag').length"), 32);
      assert.equal(await run("Array.from(document.querySelectorAll('.feature-row .pending-tag')).every(tag=>tag.innerText==='미구현')"), true);
      const report = {
        ok: true,
        steamBuild: data.games.eu5.profile.steamBuild,
        eligible: 13,
        held,
        editableBeforeConnection: true,
        gameWrites,
        singleList: true,
        pinAndUnpin: true,
        interceptedSteamArgs: opens[0],
        autoConnectStatus: status.auto,
        checks, sessions,
        cancelled: true,
        gameProcessAccess: false,
        gameLaunched: false,
      };
      fs.writeFileSync(path.join(out, 'main-result.json'), JSON.stringify(report, null, 2));
      console.log('PASS production main IPC, installed EU5 profile and intercepted Steam request ' + out);
      app.quit();
    } catch (e) {
      console.error(e);
      app.exit(1);
    }
  });
});
setTimeout(() => {
  console.error('timeout');
  app.exit(1);
}, 30000);
require('../electron/main.cjs');
