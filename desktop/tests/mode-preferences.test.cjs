'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createPreferences, normalize } = require('../electron/preferences.cjs');
const { temporaryModeRoot } = require('./mode-fixture.cjs');

test('legacy options survive independent per-game switches and last selections across restarts', async t => {
  const root = await temporaryModeRoot(t);
  const legacy = {
    favorites: ['eu5', 'eu4'], theme: 'blue', volume: 37, customFiles: { eu5: 'C:\\Games\\eu5.exe' },
  };
  fs.writeFileSync(path.join(root, 'desktop-options.json'), JSON.stringify(legacy));
  const store = createPreferences(root);
  assert.deepEqual(store.get().modeProfiles, {});
  // The renderer sends the complete map, preserving the other game's profile.
  function update(game, delta) {
    const { modeProfiles } = store.get();
    store.patch({ modeProfiles: { ...modeProfiles, [game]: { ...modeProfiles[game], ...delta } } });
  }
  update('eu5', { enabled: true, last: '고려 1.4' });
  update('eu4', { enabled: true });
  update('eu5', { enabled: false });
  update('eu4', { last: '유럽 무역' });
  const expected = { eu5: { enabled: false, last: '고려 1.4' }, eu4: { enabled: true, last: '유럽 무역' } };
  const restarted = createPreferences(root);
  const displayed = restarted.forDisplay();
  for (const [key, value] of Object.entries(legacy)) assert.deepEqual(displayed[key], value);
  assert.deepEqual(displayed.modeProfiles, expected);
  restarted.patch({ volume: 66 });
  assert.deepEqual(createPreferences(root).get().modeProfiles, expected);
});

test('only trainer IDs and their own typed preference fields are kept', () => {
  const profiles = JSON.parse('{"__proto__":{"enabled":true},"constructor":{"last":"bad"}}');
  Object.assign(profiles, {
    unknown: { enabled: true }, elden: { last: 'preview' }, steam_227300: { enabled: true },
    eu5: { enabled: 'true', last: '고려', path: 'bad', values: { A10: 1 } },
    eu4: { enabled: false, last: 0 }, slotbound: [{ enabled: true }], victoria3: null,
  });
  assert.deepEqual(normalize({ modeProfiles: profiles }).modeProfiles, {
    eu5: { last: '고려' }, eu4: { enabled: false },
  });
  const inherited = Object.create({ eu4: { enabled: true } });
  inherited.eu5 = Object.create({ enabled: true, last: '외부 값' });
  assert.deepEqual(normalize({ modeProfiles: inherited }).modeProfiles, {});
  assert.deepEqual(normalize(Object.create({ modeProfiles: profiles })).modeProfiles, {});
  for (const invalid of [null, false, [], 'eu4']) {
    assert.deepEqual(normalize({ modeProfiles: invalid }).modeProfiles, {});
  }
});

test('last accepts only usable preset basenames without the .hxm extension', () => {
  const profile = last => normalize({ modeProfiles: { eu5: { enabled: true, last } } }).modeProfiles.eu5;
  const longest = '가'.repeat(100);
  assert.deepEqual(profile(longest), { enabled: true, last: longest });
  for (const name of [
    '', ' 앞', '뒤 ', '끝.', '.숨김', 'a.HxM', '..', '../a', 'dir\\a', 'C:\\a', 'a:b',
    'a\0b', 'a\u202eb', '\ud800', longest + '가', 'CON', 'aux.txt', 'LPT¹', 'com1',
  ]) assert.deepEqual(profile(name), { enabled: true }, JSON.stringify(name));
});

test('a locked settings file cannot lose saved profiles to stale defaults after unlock', async t => {
  const root = await temporaryModeRoot(t);
  const file = path.join(root, 'desktop-options.json');
  const modeProfiles = { eu5: { enabled: true, last: '고려' } };
  fs.writeFileSync(file, JSON.stringify({ modeProfiles }));
  const read = fs.readFileSync;
  const lock = t.mock.method(fs, 'readFileSync', (target, ...args) => {
    if (target === file) throw Object.assign(Error('Sharing violation'), { code: 'EBUSY' });
    return read(target, ...args);
  }).mock;
  const store = createPreferences(root);
  assert.equal(store.forDisplay().settingsReadOnly, true);
  const stale = { modeProfiles: {} };
  assert.throws(() => store.patch(stale), /잠금/);
  lock.restore();
  assert.throws(() => store.patch(stale), /목록/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), { modeProfiles });
  assert.deepEqual(store.forDisplay().modeProfiles, modeProfiles);
  store.patch({ modeProfiles: { ...modeProfiles, eu4: { enabled: false } } });
  assert.deepEqual(createPreferences(root).get().modeProfiles, { ...modeProfiles, eu4: { enabled: false } });
});

test('a damaged options file restores the last saved game profiles from backup', async t => {
  const root = await temporaryModeRoot(t);
  const modeProfiles = { eu5: { last: '고려' }, victoria3: { enabled: false } };
  createPreferences(root).patch({ modeProfiles });
  fs.writeFileSync(path.join(root, 'desktop-options.json'), '{');
  const recovered = createPreferences(root).forDisplay();
  assert.deepEqual(recovered.modeProfiles, modeProfiles);
  assert.match(recovered.settingsWarning, /백업/);
  assert.deepEqual(createPreferences(root).get().modeProfiles, modeProfiles);
});
