const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { games, library, isTrainer } = require('../../../desktop/electron/game-catalog.cjs');
const { normalize } = require('../../../desktop/electron/preferences.cjs');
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
  assert.equal(meta.tool, undefined);
  assert.equal(isTrainer('victoria3'), false);
  assert.deepEqual(require('../features.json'), []);
  const legacy = ['steam_529340'];
  const saved = normalize({ favorites: legacy, hiddenGames: legacy, hiddenArt: legacy });
  for (const key of ['favorites', 'hiddenGames', 'hiddenArt']) assert.deepEqual(saved[key], ['victoria3']);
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
