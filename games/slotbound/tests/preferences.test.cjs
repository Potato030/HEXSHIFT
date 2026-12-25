'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createPreferences } = require('../../../desktop/electron/preferences.cjs');

test('Slotbound retains library favorites and display options when promoted to a trainer', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hexshift-slotbound-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const previous = {
    favorites: ['eu4', 'steam_4459590', 'slotbound'],
    hiddenArt: ['steam_4459590'],
    hiddenKeys: ['steam_4459590', 'eu5'],
  };
  fs.writeFileSync(path.join(dir, 'desktop-options.json'), JSON.stringify(previous));
  const prefs = createPreferences(dir);
  assert.deepEqual(prefs.get().favorites, ['eu4', 'slotbound']);
  prefs.patch({ volume: 77 });
  const saved = createPreferences(dir).get();
  assert.deepEqual(saved.favorites, ['eu4', 'slotbound']);
  assert.deepEqual(saved.hiddenArt, ['slotbound']);
  assert.deepEqual(saved.hiddenKeys, ['slotbound', 'eu5']);
});
