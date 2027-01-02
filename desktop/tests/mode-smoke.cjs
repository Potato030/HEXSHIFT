'use strict';
// Run the real packaged modules, UI and Windows key service against two
// isolated, in-memory identities. Game activity is a projected snapshot.
const { app, BrowserWindow, ipcMain } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { setTimeout: wait } = require('node:timers/promises');
const assert = require('node:assert/strict');
const desktop = path.resolve(__dirname, '..');
const base = path.join(desktop, 'test-output');
fs.mkdirSync(base, { recursive: true });
const output = fs.mkdtempSync(path.join(base, 'modes-'));
const resources = process.env.HEXSHIFT_TEST_PACKAGE && path.join(process.env.HEXSHIFT_TEST_PACKAGE, 'resources');
const root = resources ? path.join(resources, 'app.asar') : desktop;
const bin = resources ? path.join(resources, 'bin') : path.join(desktop, '../build/desktop');
const assets = resources ? path.join(resources, 'app.asar.unpacked/assets') : path.join(bin, 'resources');
const fromApp = name => require(path.join(root, 'electron', name + '.cjs'));
const { EngineClient } = fromApp('engine-client');
const { createModeCodec } = fromApp('mode-codec');
const { registerModePresets } = fromApp('mode-ipc');
const { validateRequest } = fromApp('protocol');
const profile = path.join(output, 'profile');
app.setPath('userData', profile);
app.setPath('sessionData', profile);
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
const docs = path.join(output, 'Documents');
const folder = path.join(docs, 'HEXSHIFT', 'Europa Universalis V');
const engines = [];
function fixture(id) {
  const instance = new EngineClient(path.join(bin, 'HEXSHIFT.Engine.exe'),
    ['--root', bin, '--data', path.join(output, id), '--no-process-access'],
    { cwd: bin, env: { ...process.env, HEXSHIFT_MODE_TEST_ID: '' } });
  engines.push(instance);
  return instance;
}
async function main() {
  const engine = fixture('home');
  const other = fixture('away');
  const otherKeys = createModeCodec((method, params) => other.request(method, params));
  const state = await engine.request('snapshot');
  assert.equal(state.game, 'eu5');
  const values = { ship_speed: 300, siege_ability: 200, land_speed: 200 };
  state.settings.savedModes = values;
  state.offline = true;
  const preferences = fromApp('preferences').createPreferences(path.join(output, 'prefs'));
  await preferences.ready();
  const win = new BrowserWindow({ show: false, width: 1350, height: 830, webPreferences: {
    preload: path.join(root, 'electron/preload.cjs'), contextIsolation: true, sandbox: true,
    nodeIntegration: false, backgroundThrottling: false,
  } });
  const js = code => win.webContents.executeJavaScript(code);
  const test = async (expr) => {
    for (let i = 0; i < 160; ++i) { if (await js(expr)) return; await wait(60); }
    throw Error('Timeout ' + expr + ' ' + await js('document.body.innerText.slice(-450)'));
  };
  const click = async selector => {
    const target = 'document.querySelector(' + JSON.stringify(selector) + ')';
    await test('!!'+target+' && !'+target+'.disabled');
    await js(target+'.click()');
    await wait(120);
  };
  const capture = async name => {
    await wait(500);
    win.setSize(win.getSize()[0] === 1350 ? 1348 : 1350, 830, false);
    win.webContents.invalidate();
    await wait(650);
    await win.webContents.capturePage(undefined,{stayHidden:true,stayAwake:true});
    await wait(430);
    fs.writeFileSync(path.join(output, name + '.png'), (await win.webContents.capturePage()).toPNG());
  };
  const emit = async () => {
    win.webContents.send('engine:event', { event: 'state', data: engine.stamp(state) });
    await wait(120);
  };
  const requests = [];
  const bindings = (name, fn) => ipcMain.handle(name, (_, ...args) => fn(...args));
  const errors = [];
  win.webContents.on('console-message', e => { if (e.level === 'error' || e.level === 3) errors.push(e.message); });
  const picker = [];

  let scans = 0, openedFolders = 0;
  registerModePresets({
    app: { getPath: id => { assert.equal(id, 'documents'); return docs; } },
    handle: (name, fn) => bindings(name, (...args) => { if (name === 'modes:list') ++scans; return fn(...args); }),
    state: () => state, engine, mainWindow: win, closing: () => false,
    shell: { openPath: async p => { assert.equal(p,folder); ++openedFolders; return ''; } },
    dialog: { showOpenDialog: async () => ({ canceled: !picker.length, filePaths: picker.splice(0,1) }) },
  });
  bindings('engine:request', (method, params) => {
    validateRequest(method, params);
    if (method === 'snapshot') return engine.stamp(state);
    assert.equal(method, 'restorePresetMode');
    assert.equal(params.game, 'eu5');
    assert.equal(params.country, 'KOR');
    assert.equal(params.processId, state.processId);
    assert.equal(params.value, values[params.id]);
    requests.push(params.id);
    state.features.find(f => f.game === 'eu5' && f.id === params.id).enabled = true;
    return engine.stamp(state);
  });
  bindings('preferences:get', async () => ({ ...await preferences.get(), startInLibrary: false, reduceMotion: true }));
  bindings('preferences:patch', delta => preferences.patch(delta));
  bindings('game:library', () => ({ games: { eu5: { installed: true, compatible: true } }, extra: [] }));
  bindings('game:play-status', () => null);
  bindings('assets:root', () => pathToFileURL(assets + path.sep).href);
  bindings('update:status', () => ({ status: 'idle', current: '2.0.26b' }));
  win.webContents.session.enableNetworkEmulation({ offline: true });
  await win.loadFile(path.join(root, 'dist/index.html'));
  await win.webContents.insertCSS('*, *::before, *::after { animation: none !important; transition: none !important; }');
  await test("!!document.querySelector('[data-trigger=save]')");
  assert.equal(fs.existsSync(folder), false);
  assert.equal(await js("document.querySelector('.save-pill').getAttribute('aria-checked')"), 'true');
  await click('[data-trigger=save]');
  await capture('menu');
  await click('.pop-save .menu-action:nth-of-type(3)');
  assert.equal(openedFolders,1);
  await click('[data-trigger=save]');
  await click('.pop-save .menu-action:first-of-type');
  await test("document.querySelectorAll('.saved-review input:checked').length===3");
  await js("(()=>{let f=document.querySelector('.mode-filename input');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(f,'고려 전쟁'); f.dispatchEvent(new Event('input',{bubbles:true}))})()");
  await capture('export');
  await click('.review-actions .primary');
  await test("!document.querySelector('.mode-library')");
  const file = path.join(folder, '고려 전쟁.hxm');
  const bytes = fs.readFileSync(file);
  assert.equal(bytes.subarray(0,3).toString(), 'HXM');
  assert.ok(!bytes.includes('ship_speed'));
  assert.deepEqual(state.settings.savedModes, values);
  assert.deepEqual(requests, []);
  assert.deepEqual((await otherKeys.decode(bytes)).values,values);
  // External file detection must work with memory disabled and a profile
  // containing only one-time input, unrelated games, or damaged files.
  await click('.save-pill');
  await test("document.querySelector('.save-pill').getAttribute('aria-checked')==='false'");
  assert.deepEqual(state.settings.savedModes,values);
  assert.deepEqual(fs.readFileSync(file),bytes);
  state.settings.savedModes = null;
  const home = createModeCodec((method, params) => engine.request(method, params));
  fs.writeFileSync(path.join(folder, 'Victoria.hxm'), await home.encode({
    format: 'HEXSHIFT', version: 1, game: 'victoria3', values: { gold: 250 },
  }));
  Object.assign(state, { connected:true, processId:12345, country:'KOR', processRunning:true, scanning:false });
  for (const f of state.features.filter(f=>f.game==='eu5')) f.ready=true;
  await emit();
  assert.equal(scans,0);
  assert.equal(await js("!!document.querySelector('.mode-library')"),false);
  await click('.save-pill');
  await test("document.querySelector('.save-pill').getAttribute('aria-checked')==='true'");
  await emit();
  assert.equal(await js("!!document.querySelector('.mode-library')"),false);
  state.connected=false;await emit();
  state.connected=true;await emit();
  await test("document.querySelectorAll('.saved-review input:checked').length===3");
  assert.equal(await js("document.querySelectorAll('.mode-choice').length"),1);
  await capture('load');
  const before = scans;
  await emit();await emit();await emit();
  assert.equal(scans,before);
  assert.deepEqual(requests,[]);
  await click('.review-actions button:first-child');
  await emit();
  assert.equal(await js("!!document.querySelector('.mode-library')"),false);
  await click('[data-trigger=save]');
  await click('.pop-save .menu-action:nth-of-type(2)');
  await test("document.querySelectorAll('.mode-choice').length===1");
  const external = path.join(output, '다른 PC에서 보낸 설정.hxm');
  fs.writeFileSync(external, await otherKeys.encode({
    format:'HEXSHIFT',version:1,game:'eu5',values,
  }));
  picker.push(external);
  await click('.mode-file-actions button:first-child');
  await test("document.querySelector('.mode-choice[aria-pressed=true]')?.textContent.includes('다른 PC')");
  assert.deepEqual(requests,[]);
  assert.equal(await js("!!document.querySelector('input[type=password]')"),false);
  await capture('imported');
  const imported=path.join(folder,path.basename(external));
  const ok=fs.readFileSync(imported);
  const damaged=Buffer.from(ok); damaged[damaged.length-1]^=1;
  fs.writeFileSync(imported,damaged);
  await click('.review-actions .primary');
  await test("!!document.querySelector('.mode-feedback [role=alert]')");
  assert.deepEqual(requests,[]);
  assert.equal(preferences.get().modeProfiles.eu5.last,undefined);
  fs.writeFileSync(imported,ok);
  await click('.saved-review input');
  await click('.review-actions .primary');
  await test("!document.querySelector('.mode-library')");
  assert.equal(requests.length,2);
  assert.equal(new Set(requests).size,2);
  assert.equal(state.settings.savedModes,null);
  await emit();
  assert.equal(await js("!!document.querySelector('.mode-library')"),false);
  assert.equal(preferences.get().modeProfiles.eu5.last,'다른 PC에서 보낸 설정');
  // A later exported file should not override the last one the user applied.
  fs.writeFileSync(path.join(folder,'가장 최근 내보낸 파일.hxm'),bytes);
  state.connected=false;await emit();
  for(const f of state.features.filter(f=>f.game==='eu5'))f.enabled=false;
  state.connected=true;await emit();
  await test("document.querySelector('.mode-choice[aria-pressed=true]')?.textContent.includes('다른 PC')");
  assert.equal(requests.length,2);
  await capture('recent');
  await click('.review-actions button:first-child');
  await click('.save-pill');
  const disabledScans=scans;
  state.connected=false;await emit();
  state.connected=true;await emit();
  assert.equal(scans,disabledScans);
  assert.equal(await js("!!document.querySelector('.mode-library')"),false);
  await click('[data-trigger=save]');
  await click('.pop-save .menu-action:nth-of-type(2)');
  await test("document.querySelector('.mode-choice[aria-pressed=true]')?.textContent.includes('다른 PC')");
  assert.equal(requests.length,2);
  assert.deepEqual(errors,[]);
  console.log('PASS encrypted profiles, two isolated Windows identities, real renderer and IPC, projected game', output);
  win.destroy();
}
app.whenReady().then(main).then(async () => {
  for (const engine of engines) await engine.shutdown();
  app.exit(0);
}).catch(async error => {
  console.error(error.stack || error);
  for (const engine of engines) await engine.shutdown().catch(() => {});
  app.exit(1);
});
