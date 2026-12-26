const test = require('node:test');
const assert = require('node:assert/strict');
const {games, isTrainer} = require('../../../desktop/electron/game-catalog.cjs');
const features = require('../features.json');

test('ELDEN RING is a launch-only preview with no active rows or mod tools', () => {
  assert.equal(games.elden.steamId, '1245620');
  assert.equal(games.elden.kind, 'preview');
  assert.equal(isTrainer('elden'), false);
  assert.equal(games.elden.tool, undefined);
  assert.equal(features.length, 32);
  assert.ok(features.every(row => row.mode === 'pending' && !row.defaultKey));
});
