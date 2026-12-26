const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { createPreferences } = require('../electron/preferences.cjs');

function profile(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hexshift-options-'));
  t.after(() => fs.rmSync(root, { force: true, recursive: true }));
  const file = path.join(root, 'desktop-options.json');
  const options = { favorites: ['eu5', 'victoria3'], volume: 42, theme: 'violet' };
  fs.writeFileSync(file, JSON.stringify(options));
  return { root, file, options };
}

function block(t, file) {
  const read = fs.readFileSync;
  return t.mock.method(fs, 'readFileSync', (target, ...args) => {
    if (target === file) throw Object.assign(Error('Sharing violation'), { code: 'EBUSY' });
    return read(target, ...args);
  }).mock;
}

test('a sharing violation never overwrites an existing desktop profile', async t => {
  const { root, file, options } = profile(t);
  const lock = block(t, file);
  const store = createPreferences(root);
  assert.equal(store.forDisplay().settingsReadOnly, true);
  assert.throws(() => store.patch({ volume: 88 }), /잠금/);
  assert.deepEqual(fs.readdirSync(root), ['desktop-options.json']);
  lock.restore();
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), options);
  const saved = store.patch({ volume: 70 });
  assert.equal(saved.volume, 70);
  assert.equal(saved.theme, options.theme);
  assert.deepEqual(saved.favorites, options.favorites);
  assert.deepEqual(createPreferences(root).get(), saved);
});

test('after retry a list created from stale defaults cannot replace the real list', async t => {
  const { root, file, options } = profile(t);
  const lock = block(t, file);
  const store = createPreferences(root);
  lock.restore();
  for (let click = 0; click < 2; click++)
    assert.throws(() => store.patch({ favorites: ['eu4'] }), /목록/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), options);
  const displayed = store.forDisplay();
  assert.deepEqual(displayed.favorites, options.favorites);
  assert.deepEqual(store.patch({ favorites: [...displayed.favorites, 'eu4'] }).favorites,
    [...options.favorites, 'eu4']);
  store.patch({ favorites: options.favorites });
  const retry = block(t, file);
  const next = createPreferences(root);
  retry.restore();
  await next.ready();
  assert.deepEqual(next.get().favorites, options.favorites);
});

test('latest valid desktop options survive corruption or loss of the primary', t => {
  const { root, file, options } = profile(t);
  const store = createPreferences(root);
  const latest = store.patch({ volume: 31 });
  const previous = file + '.bak';
  assert.deepEqual(JSON.parse(fs.readFileSync(previous)), latest);
  for (const broken of ['{', 'null', '[]']) {
    fs.writeFileSync(file, broken);
    const recovered = createPreferences(root);
    assert.deepEqual(recovered.get(), latest);
    assert.deepEqual(JSON.parse(fs.readFileSync(file)), latest);
    assert.deepEqual(JSON.parse(fs.readFileSync(previous)), latest);
    assert.ok(fs.readdirSync(root).some(f => f.startsWith('desktop-options.json.corrupt-')
      && fs.readFileSync(path.join(root, f), 'utf8') === broken));
  }
  fs.unlinkSync(file);
  assert.deepEqual(createPreferences(root).get().favorites, options.favorites);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)), latest);
  fs.writeFileSync(file, '{');
  fs.writeFileSync(previous, 'null');
  assert.deepEqual(createPreferences(root).get().favorites, []);
  assert.ok(fs.readdirSync(root).some(f => f.startsWith('desktop-options.json.bak.corrupt-')));
});

test('a stale preferences writer cannot overwrite external edits', t => {
  const { root, file, options } = profile(t);
  const store = createPreferences(root);
  fs.writeFileSync(file, JSON.stringify({ ...options, favorites: ['eu4'] }));
  assert.throws(() => store.patch({ volume: 70 }), /변경/);
  assert.deepEqual(JSON.parse(fs.readFileSync(file)).favorites, ['eu4']);
  assert.ok(!fs.readdirSync(root).some(f => f.endsWith('.tmp')));
});
