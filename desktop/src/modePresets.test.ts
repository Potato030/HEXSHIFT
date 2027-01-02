import test from 'node:test';
import assert from 'node:assert/strict';
import type { Feature, ModePreset, Snapshot } from '../shared/types';
import { exportValues, loadChoices, modeRows } from './modes/saved';

function fixture(): Snapshot {
  const effect: Feature = {
    id: 'speed', label: '속도', group: '군사', game: 'eu5', kind: 'modifier', mode: 'external',
    status: 'active', step: 1, min: -30, max: 300, value: 23, appliedValue: -2,
    unitScale: 1, enabled: true, ready: true, pinned: false, hint: '',
  };
  return {
    game: 'eu5', connected: true, offline: true, processRunning: true, processId: 31,
    country: 'KOR', busy: false, scanning: false, status: '', message: '',
    settings: { sound: false, toasts: true, hotkeys: true, gameHotkeys: true, savedModes: null,
      paths: {}, pins: [] },
    features: [
      effect, { ...effect, id: 'morale', kind: 'toggle', appliedValue: 0 },
      { ...effect, id: 'money', kind: 'number' }, { ...effect, id: 'target', targets: ['a'] },
      { ...effect, id: 'other', game: 'eu4' }, { ...effect, id: 'unknown', appliedValue: null },
      { ...effect, id: 'held', enabled: false, status: 'experimental-validation-hold' },
    ],
  };
}

test('exports applied values with memory off, never drafts, targets or a stale connection', () => {
  const s = fixture();
  assert.deepEqual(exportValues(s, 'active'), { speed: -2, morale: 0 });
  assert.deepEqual(exportValues(s, 'saved'), {});
  for (const changes of [{ connected: false }, { offline: false }, { scanning: true }, { resuming: true }])
    assert.deepEqual(exportValues({ ...s, ...changes }, 'active'), {});
  s.settings.savedModes = { speed: 12, target: 30, money: 6, other: 1 };
  assert.deepEqual(exportValues({ ...s, connected: false }, 'saved'), { speed: 12 });
});

test('only the current game is offered and local memory does not duplicate a named preset', () => {
  const s = fixture();
  const files: ModePreset[] = [
    { game: 'eu4', name: '다른 게임', values: { speed: 20 } },
    { game: 'eu5', name: '훈련', values: { speed: 15 } },
    { game: 'eu5', name: '전쟁', values: { speed: 20, morale: 0 } },
    { game: 'eu5', name: '백업', values: { morale: 0, speed: 20 } },
  ];
  const names = (last?: string) => loadChoices(s, files, last).map(item => item.name);
  assert.deepEqual(names(), ['훈련', '전쟁', '백업']);
  s.settings.savedModes = { morale: 0, speed: 20 };
  assert.deepEqual(names('전쟁'), ['전쟁', '훈련', '백업']);
  assert.deepEqual(names('백업'), ['백업', '훈련', '전쟁']);
  assert.deepEqual(names('다른 게임'), ['훈련', '전쟁', '백업']);
  s.settings.savedModes = { speed: 20 };
  assert.deepEqual(names('삭제된 파일'), ['훈련', '전쟁', '백업']);
  assert.equal(loadChoices(s, [])[0].name, '최근 기억한 설정');
});

test('rejects unknown and invalid rows and blocks held or already active effects', () => {
  const s = fixture();
  const values = { speed: 20, none: 1, money: 10, target: 1, morale: 2, held: 6, unknown: 400 };
  assert.deepEqual(modeRows(s, values).map(row => [row.feature.id, row.available]),
    [['speed', false], ['held', false]]);
  s.features[0].enabled = false;
  assert.equal(modeRows(s, values)[0].available, true);
  for (const speed of [0, NaN, -31, 301, Infinity]) assert.deepEqual(modeRows(s, { speed }), []);
});
