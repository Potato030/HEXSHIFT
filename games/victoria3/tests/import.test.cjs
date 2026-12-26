'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { registerGameTools } = require('../../../desktop/electron/game-tools.cjs');
const { games } = require('../../../desktop/electron/game-catalog.cjs');

const game = 'victoria3';

function fixture(t) {
  const documents = fs.mkdtempSync(path.join(os.tmpdir(), 'hexshift-문서-'));
  t.after(() => fs.rmSync(documents, { recursive: true, force: true }));
  const profileRoot = path.join(documents, 'local', 'HEXSHIFT TEST');
  const original = path.join(documents, 'Paradox Interactive', 'Victoria 3', 'save games');
  const imported = path.join(profileRoot, 'profiles', game, 'save games');
  fs.mkdirSync(original, { recursive: true });
  const ref = { game, calls: 0, prepared: 0, notes: [], selected: [], destination: imported };
  const mainWindow = {};
  registerGameTools({
    profileRoot,
    app: { getPath: which => { assert.equal(which, 'documents'); return documents; } },
    shell: { openPath: () => assert.fail('opened a folder') },
    handle: (key, handler) => { assert.equal(key, 'game:tool'); ref.call = handler; },
    state: () => ({ game: ref.game }),
    mainWindow,
    dialog: { showOpenDialog: async (win, options) => {
      assert.equal(win, mainWindow);
      assert.equal(options.defaultPath, original);
      assert.deepEqual(options.filters[0].extensions, ['v3']);
      assert.deepEqual(options.properties, ['openFile', 'multiSelections']);
      ref.calls++;
      if (ref.onDialog) ref.onDialog();
      return { canceled: !ref.selected.length, filePaths: ref.selected };
    } },
    prepareSaves: async id => {
      assert.equal(id, game);
      ref.prepared++;
      fs.mkdirSync(imported, { recursive: true });
      return { folder: ref.destination };
    },
    broadcast: event => ref.notes.push(event),
  });
  return { original, imported, ref, use: () => ref.call(game, 'import-save', 'ignored renderer path') };
}

test('No copies or profile writes on cancel, in another game, or after changing games', async t => {
  const { ref, imported, use } = fixture(t);
  await use();
  ref.game = 'eu5';
  await assert.rejects(use());
  await assert.rejects(ref.call('eu5', 'import-save'));
  assert.equal(ref.calls, 1);
  ref.game = game;
  ref.selected = ['fake.v3'];
  ref.onDialog = () => { ref.game = 'eu4'; };
  await assert.rejects(use());
  assert.equal(ref.prepared, 0);
  assert.equal(fs.existsSync(imported), false);
  assert.deepEqual(ref.notes, []);
});

test('Only selected .v3 files are copied, preserving both same-name saves and the source', async t => {
  const { ref, original, imported, use } = fixture(t);
  const one = path.join(original, '영국 캠페인.v3');
  const two = path.join(original, '분기 2.V3');
  fs.writeFileSync(one, 'one');
  fs.writeFileSync(two, 'two');
  fs.writeFileSync(path.join(original, 'private.v3'), 'unselected');
  fs.mkdirSync(imported, { recursive: true });
  fs.writeFileSync(path.join(imported, '영국 캠페인.v3'), 'old');
  ref.selected = [one, two, two];
  await use();
  ref.selected = [one];
  await use();
  assert.equal(fs.readFileSync(one, 'utf8'), 'one');
  assert.equal(fs.readFileSync(two, 'utf8'), 'two');
  for (const [name, contents] of [['영국 캠페인.v3', 'old'], ['영국 캠페인 (2).v3', 'one'],
    ['영국 캠페인 (3).v3', 'one'], ['분기 2.V3', 'two']]) {
    assert.equal(fs.readFileSync(path.join(imported, name), 'utf8'), contents);
  }
  assert.equal(fs.readdirSync(imported).length, 4);
  assert.equal(ref.notes.length, 2);
  assert.match(ref.notes[0].data.message, /2개/);
  assert.match(ref.notes[1].data.message, /\(3\)/);
});

test('Import rejects the wrong extension, profile self-copies, directories and changed destinations', async t => {
  const { ref, original, imported, use } = fixture(t);
  const exe = path.join(original, 'not.v3.exe');
  const sub = path.join(original, 'folder.v3');
  fs.writeFileSync(exe, 'not a save');
  fs.mkdirSync(sub);
  for (const item of [exe, sub, 'relative.v3']) {
    ref.selected = [item];
    await assert.rejects(use());
  }
  assert.deepEqual(fs.readdirSync(imported), []);
  const local = path.join(imported, 'current.v3');
  fs.writeFileSync(local, 'current');
  ref.selected = [local];
  await assert.rejects(use());
  ref.destination = original;
  await assert.rejects(use());
  assert.equal(fs.readdirSync(imported).length, 1);
  assert.equal(fs.existsSync(path.join(original, 'current.v3')), false);
  assert.deepEqual(ref.notes, []);
});
