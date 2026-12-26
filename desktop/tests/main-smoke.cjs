// Exercise the production IPC wiring with a private data directory and an intercepted Steam URI.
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
const engine = require('../electron/engine-client.cjs');
let isolated = false;
const checks = [], sessions = [];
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
          row.status !== 'experimental-validation-hold';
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
      await until("document.querySelectorAll('[data-feature] .pending-tag').length===14");
      assert.equal(await run("document.querySelectorAll('.view-tabs,.view-supported').length"), 0);
      assert.equal(await run("document.querySelectorAll('[data-feature]').length"), 27);
      assert.equal(await run("document.querySelectorAll('[data-feature]:not(:has(.pending-tag))').length"), 13);
      await run("document.querySelector('[data-feature=A1] .pin-button').click()");
      await until("!!document.querySelector('.feature-group:first-child[data-section=pinned] [data-feature=A1]')");
      assert.equal(await run("document.querySelectorAll('[data-feature=A1]').length"), 1);
      await run("document.querySelector('[data-feature=A1] .pin-button').click()");
      await until("!document.querySelector('[data-section=pinned]')");
      assert.equal(await run("document.querySelectorAll('[data-feature]').length"), 27);
      assert.equal(require('electron').shell.openExternal, intercept);
      assert.equal(isolated, true);
      await assert.rejects(run("window.hexshift.request('checkGameProcess',{game:'eu5'})"), /허용되지 않은 요청/);
      assert.deepEqual(checks, []);
      await run("document.querySelector('.play-control .connect-button').click()");
      for (let i = 0; i < 100 && !opens.length; i++) await wait(50);
      assert.deepEqual(opens, ['steam://rungameid/3450310']);
      assert.deepEqual(checks, ['eu5', 'eu5']);
      const status = await run('window.hexshift.playStatus()');
      assert.equal(status.auto, true);
      await run('window.hexshift.cancelPlay()');
      assert.equal(await run('window.hexshift.playStatus()'), null);
      running = { ...await run("window.hexshift.request('snapshot')"),
        processRunning: true, processId: 47, offline: false };
      await until("!!document.querySelector('.play-control button.connect-button:enabled')");
      await run("document.querySelector('.play-control button.connect-button').click()");
      await until("document.querySelector('.play-stage')?.innerText==='플레이 중'");
      await run("document.querySelector('.play-disconnect').click()");
      await until("!!document.querySelector('.play-control button.connect-button:enabled')");
      assert.deepEqual(checks, ['eu5', 'eu5', 'eu5']);
      assert.deepEqual(sessions, [
        { method: 'connectWhenReady', game: 'eu5', processId: 47 },
        { method: 'disconnect' },
      ]);
      assert.equal(running.processRunning, true);
      assert.equal(running.connected, false);
      assert.deepEqual(opens, ['steam://rungameid/3450310']);
      running = null;
      await run("window.hexshift.request('selectGame',{game:'elden'})");
      await until("document.querySelector('.game-heading h1').textContent==='ELDEN RING'");
      assert.equal(await run("document.querySelectorAll('.feature-row .pending-tag').length"), 32);
      const report = {
        ok: true,
        steamBuild: data.games.eu5.profile.steamBuild,
        eligible: 13,
        held: 14,
        singleList: true,
        pinAndUnpin: true,
        interceptedSteamUri: opens[0],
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
