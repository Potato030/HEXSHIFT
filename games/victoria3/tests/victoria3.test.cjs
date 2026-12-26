const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { games, library, isTrainer } = require('../../../desktop/electron/game-catalog.cjs');
const { normalize } = require('../../../desktop/electron/preferences.cjs');
const features = require('../features.json');
const {
  libraryInfo,
  steamExecutable,
  steamUri,
  extraSteamUri,
} = require('../../../desktop/electron/game-info.cjs');

test('Victoria 3 has its own screen and retains the old Steam entry preferences', () => {
  const meta = games.victoria3;
  assert.equal(meta.steamId, '529340');
  assert.equal(meta.initials, 'V3');
  assert.equal(library[meta.steamId], undefined);
  assert.equal(meta.preferSteamArt, true);
  assert.equal(isTrainer('victoria3'), true);
  const legacy = ['steam_529340'];
  const saved = normalize({ favorites: legacy, hiddenGames: legacy, hiddenArt: legacy });
  for (const key of ['favorites', 'hiddenGames', 'hiddenArt']) assert.deepEqual(saved[key], ['victoria3']);
});

test('AI reach is visible by feature without changing labels, IDs or shortcuts', () => {
  const marked = (text) => features.filter((f) => f.warning === text).map((f) => f.id.slice(3)).sort();
  assert.deepEqual(marked('AI 플레이어에도 적용'), [
    'battle', 'build', 'ships', 'civil_war', 'colonize', 'enact', 'hire', 'incorporate',
    'institutions', 'interests', 'mobilize', 'movements', 'no_revolution', 'no_secession', 'no_shortages',
  ].sort());
  assert.deepEqual(marked('AI 적용 가능'), ['retool', 'secret_goals', 'travels']);
  assert.equal(features.filter((f) => f.warning).length, 18);
  assert.ok(features.every((f) => !f.label.includes('[')));
});

test('Victoria 3 controls retain their groups, shortcuts and action types', () => {
  const groups = {};
  const keys = {};
  for (const row of features) {
    (groups[row.group] ??= []).push(row.id);
    assert.equal(row.mode, 'external');
    const combo = [row.defaultMod ?? 0, row.defaultKey - 111].join(':');
    assert.equal(keys[combo], undefined, 'duplicate ' + combo);
    keys[combo] = row.id.slice(3);
  }
  assert.deepEqual(Object.entries(groups).map(([name, rows]) => [name, rows.length]), [
    ['플레이어', 24], ['인벤토리', 3], ['능력치', 1],
  ]);
  assert.equal(new Set(features.map((f) => f.id)).size, 28);
  assert.equal(new Set(features.map((f) => f.label)).size, 28);
  const bank = (mask) => Array.from({length: 11}, (_, i) => keys[mask + ':' + (i + 1)] ?? '-').join(' ');
  assert.equal(bank(0), 'health yesmen supply retool battle build ships civil_war colonize enact hire');
  assert.equal(bank(2), 'incorporate institutions interests mobilize movements research revolution - secret_goals travels no_revolution');
  assert.equal(bank(1), 'no_secession no_shortages all_research - gold investment refill infamy - - -');
  const byKind = (kind) => features.filter((row) => row.kind === kind).map((row) => row.id);
  assert.deepEqual(byKind('toggle'), ['V3_health', 'V3_refill']);
  assert.equal(byKind('action').length, 24);
  assert.deepEqual(byKind('number'), ['V3_gold', 'V3_investment']);
  for (const field of features.filter((row) => row.kind === 'number')) {
    assert.equal(field.value, 0);
    assert.equal(field.decreaseKey, field.defaultKey);
    assert.equal(field.decreaseMod, 5);
    assert.ok(field.step > 0 && field.max >= 1000000);
  }
});

test('Steam identity, artwork and executable come from the same installation', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'v3-catalog-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const apps = path.join(root, 'steamapps');
  const exe = path.join(apps, 'common', 'Victoria 3', 'binaries', 'victoria3.exe');
  const art = path.join(root, 'appcache', 'librarycache', '529340');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.mkdirSync(art, { recursive: true });
  fs.writeFileSync(exe, '');
  fs.writeFileSync(path.join(art, 'library_hero.jpg'), '');
  fs.writeFileSync(path.join(art, 'library_600x900.jpg'), '');
  fs.writeFileSync(
    path.join(apps, 'appmanifest_529340.acf'),
    '"appid" "529340"\n"StateFlags" "4"\n"name" "Victoria 3"\n"installdir" "Victoria 3"'
  );
  const data = await libraryInfo(root);
  assert.equal(data.games.victoria3.installed, true);
  assert.equal(
    data.extra.some((item) => item.id === 'steam_529340'),
    false
  );
  assert.match(data.games.victoria3.art.hero, /library_hero\.jpg$/);
  assert.match(data.games.victoria3.art.cover, /library_600x900\.jpg$/);
  assert.equal(await steamExecutable('victoria3', root), exe);
  assert.equal(steamUri('victoria3', data.games), 'steam://rungameid/529340');
  await assert.rejects(extraSteamUri('steam_529340', root));
});
