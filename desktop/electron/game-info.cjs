const fs = require('node:fs/promises');
const path = require('node:path');
const { games: catalog, library: libraryCatalog, knownGame } = require('./game-catalog.cjs');
const { fileBuild, compatibleFile } = require('./build-compatibility.cjs');
const { jigsawInstalled, battlestateLauncher } = require('./other-launchers.cjs');

async function readLocal(file) {
  try {
    const meta = await fs.stat(file);
    if (meta.isFile() && meta.size < 32 * 1024 * 1024) return await fs.readFile(file, 'utf8');
  } catch {
    /* Steam and individual games are optional. */
  }
  return '';
}

// Keep only two public game statistics. Do not return raw Steam config or account identifiers.
function readStats(text, appIds) {
  const result = {};
  const stack = [];
  let key = '';
  for (const line of text.split(/\r?\n/)) {
    const item = line.trim();
    if (item === '{') {
      stack.push(key);
      key = '';
      continue;
    }
    if (item === '}') {
      stack.pop();
      continue;
    }
    const keyOnly = /^"([^"]+)"$/.exec(item);
    if (keyOnly) {
      key = keyOnly[1].toLowerCase();
      continue;
    }
    const id = stack.at(-1);
    if (stack.at(-2) !== 'apps' || !appIds.has(id)) continue;
    const field = /^"(Playtime|LastPlayed)"\s+"(\d{1,12})"$/i.exec(item);
    if (!field) continue;
    const entry = (result[id] ||= {});
    const value = Number(field[2]);
    if (field[1].toLowerCase() === 'playtime') entry.minutes = value;
    else if (value > 0) entry.lastPlayed = value;
  }
  return result;
}

async function accountStats(root, ids) {
  let folders;
  try {
    folders = await fs.readdir(path.join(root, 'userdata'), { withFileTypes: true });
  } catch {
    return {};
  }
  const users = folders.filter((f) => f.isDirectory() && /^\d+$/.test(f.name));
  // Avoid mixing histories on shared installations.
  if (users.length > 1) return null;
  if (!users.length) return {};
  return readStats(
    await readLocal(path.join(root, 'userdata', users[0].name, 'config', 'localconfig.vdf')),
    ids
  );
}

const gameIds = new Set(
  Object.values(catalog)
    .map((g) => g.steamId)
    .filter((id) => /^\d+$/.test(id))
);
let steamRoot;
function findSteam() {
  const fallback = path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'Steam');
  if (process.platform !== 'win32' || !process.env.SystemRoot) return Promise.resolve(fallback);
  return new Promise((resolve) => {
    const reg = path.join(process.env.SystemRoot, 'System32', 'reg.exe');
    require('node:child_process').execFile(
      reg,
      ['query', 'HKCU\\Software\\Valve\\Steam', '/v', 'SteamPath'],
      { windowsHide: true, timeout: 2500 },
      (error, stdout) => {
        const folder = !error && stdout.match(/SteamPath\s+REG_SZ\s+([A-Z]:[\\/].+)$/im)?.[1]?.trim();
        resolve(folder || fallback);
      }
    );
  });
}

async function steamFolders(root) {
  const folders = new Set([root]);
  const libraries = await readLocal(path.join(root, 'steamapps', 'libraryfolders.vdf'));
  for (const link of libraries.matchAll(/^\s*"path"\s+"([^"]+)"/gim)) {
    const local = link[1].replaceAll('\\\\', '\\');
    if (/^[A-Z]:\\/i.test(local)) folders.add(local);
  }
  return folders;
}
function field(text, key) {
  return text.match(new RegExp('^\\s*"' + key + '"\\s+"([^"\\r\\n]*)"', 'mi'))?.[1] || '';
}
async function manifest(dir, id) {
  const text = await readLocal(path.join(dir, 'steamapps', 'appmanifest_' + id + '.acf'));
  if (field(text, 'appid') !== id) return null;
  return {
    installed: !!(Number(field(text, 'StateFlags')) & 4),
    lastPlayed: Number(field(text, 'LastPlayed')) || null,
    name: field(text, 'name')
      .replace(/[\x00-\x1f]/g, ' ')
      .trim()
      .slice(0, 170),
    folder: field(text, 'installdir'),
    dir,
  };
}
async function installedApps(folders, full) {
  const apps = new Map();
  for (const dir of folders) {
    let ids = Array.from(gameIds);
    if (full) {
      let names;
      try {
        names = await fs.readdir(path.join(dir, 'steamapps'));
      } catch {
        continue;
      }
      ids = names.map((n) => /^appmanifest_([1-9]\d{0,9})\.acf$/i.exec(n)?.[1]).filter(Boolean);
    }
    for (let i = 0; i < ids.length; i += 12) {
      await Promise.all(
        ids.slice(i, i + 12).map(async (id) => {
          if (apps.get(id)?.installed) return;
          const item = await manifest(dir, id);
          if (item) apps.set(id, item);
        })
      );
    }
  }
  return apps;
}
const { pathToFileURL } = require('node:url');
async function cachedArt(root, id) {
  const cache = path.join(root, 'appcache', 'librarycache');
  const paths = [path.join(cache, id), cache];
  try {
    const entries = await fs.readdir(paths[0], { withFileTypes: true });
    for (const e of entries)
      if (e.isDirectory() && /^[0-9a-f]{32,64}$/i.test(e.name)) paths.push(path.join(paths[0], e.name));
  } catch {}
  const images = {};
  for (const folder of paths) {
    try {
      const names = await fs.readdir(folder, { withFileTypes: true });
      for (const entry of names) {
        if (!entry.isFile()) continue;
        const name =
          folder === cache
            ? entry.name.startsWith(id + '_')
              ? entry.name.slice(id.length + 1)
              : ''
            : entry.name;
        const key = /^library_hero\.(jpg|png|webp)$/i.test(name)
          ? 'hero'
          : /^(library_header|header)\.(jpg|png|webp)$/i.test(name)
            ? 'header'
            : /^(library_600x900|library_capsule)\.(jpg|png|webp)$/i.test(name)
              ? 'cover'
              : null;
        if (key && !images[key]) images[key] = pathToFileURL(path.join(folder, entry.name)).href;
      }
    } catch {}
    if (images.hero && images.header && images.cover) break;
  }
  return images;
}
function isExtra(id, app) {
  return (
    !gameIds.has(id) &&
    !['228980', '431960'].includes(id) &&
    app.installed &&
    !!app.name &&
    !/^Steam (Linux Runtime|Common Redistributables)/i.test(app.name)
  );
}
async function libraryInfo(root, full = true) {
  const system = !root;
  if (!root) root = await (steamRoot ||= findSteam());
  const apps = await installedApps(await steamFolders(root), full);
  const ids = new Set([...gameIds, ...apps.keys(), ...Object.keys(libraryCatalog)]);
  const stats = await accountStats(root, ids);
  const facts = (id) => ({
    installed: !!apps.get(id)?.installed,
    minutes: stats?.[id]?.minutes ?? null,
    lastPlayed: stats === null ? null : (stats[id]?.lastPlayed ?? apps.get(id)?.lastPlayed ?? null),
  });
  const games = Object.fromEntries(
    Object.entries(catalog).map(([game, item]) => [game, facts(item.steamId)])
  );
  if (full)
    for (const [game, item] of Object.entries(catalog)) {
      if (item.preferSteamArt) games[game].art = await cachedArt(root, item.steamId);
    }
  const extra = [];
  if (full)
    for (const [id, [title, initials, genres]] of Object.entries(libraryCatalog)) {
      if (!gameIds.has(id)) extra.push({ id: 'steam_' + id, title, initials, genres, ...facts(id) });
    }
  for (const [id, app] of apps) {
    if (!isExtra(id, app) || Object.hasOwn(libraryCatalog, id)) continue;
    extra.push({ id: 'steam_' + id, title: app.name, ...facts(id) });
  }
  if (full)
    for (let i = 0; i < extra.length; i += 8) {
      await Promise.all(
        extra
          .slice(i, i + 8)
          .map(async (item) => Object.assign(item, await cachedArt(root, item.id.slice(6))))
      );
    }
  if (full && system && jigsawInstalled())
    extra.push({
      id: 'ms_jigsaw',
      title: 'Microsoft Jigsaw',
      initials: 'MJ',
      genres: '퍼즐',
      source: 'Microsoft Store',
      installed: true,
      minutes: null,
      lastPlayed: null,
    });
  if (full && system && (await battlestateLauncher()))
    extra.push({
      id: 'bsg_eft',
      title: 'Escape from Tarkov',
      initials: 'EFT',
      genres: '슈팅, 생존',
      source: 'Battlestate Games',
      installed: true,
      minutes: null,
      lastPlayed: null,
    });
  return { games, extra };
}
async function gameInfo(root) {
  return (await libraryInfo(root, false)).games;
}
async function extraSteamUri(key, root) {
  const id = typeof key === 'string' && /^steam_([1-9]\d{0,9})$/.exec(key)?.[1];
  if (!id || gameIds.has(id)) throw Error('알 수 없는 게임입니다.');
  if (!root) root = await (steamRoot ||= findSteam());
  for (const dir of await steamFolders(root)) {
    const app = await manifest(dir, id);
    if (app && isExtra(id, app)) return 'steam://rungameid/' + id;
  }
  throw Error('Steam 설치 정보를 다시 확인하세요.');
}
function steamUri(game, info) {
  const id = Object.hasOwn(catalog, game) && catalog[game].steamId;
  if (typeof game !== 'string' || !gameIds.has(id) || !info[game]?.installed)
    throw new Error('Steam에서 설치된 게임을 확인하지 못했습니다.');
  return 'steam://rungameid/' + id;
}
function storeUri(game, store) {
  const extra = typeof game === 'string' && /^steam_([1-9]\d{0,9})$/.exec(game)?.[1];
  if (store === 'steam' && extra && Object.hasOwn(libraryCatalog, extra))
    return 'https://store.steampowered.com/app/' + extra + '/';
  if (!Object.hasOwn(catalog, game)) throw Error('지원하지 않는 게임입니다.');
  if (store === 'steam' && gameIds.has(catalog[game].steamId))
    return 'https://store.steampowered.com/app/' + catalog[game].steamId + '/';
  if (typeof store === 'string' && Object.hasOwn(catalog[game].stores || {}, store))
    return catalog[game].stores[store];
  throw Error('지원하지 않는 상점입니다.');
}
async function steamExecutable(game, root) {
  if (!knownGame(game)) return null;
  const id = catalog[game].steamId;
  if (!gameIds.has(id)) return null;
  if (!root) root = await (steamRoot ||= findSteam());
  const ending = catalog[game].executable.split('/');
  for (const dir of await steamFolders(root)) {
    const app = await manifest(dir, id);
    if (
      !app?.installed ||
      !app.folder ||
      app.folder === '.' ||
      app.folder === '..' ||
      /[\\/:]/.test(app.folder)
    )
      continue;
    const file = path.join(dir, 'steamapps', 'common', app.folder, ...ending);
    try {
      if ((await fs.stat(file)).isFile()) return file;
    } catch {}
  }
  return null;
}
module.exports = {
  findSteam,
  gameInfo,
  libraryInfo,
  readStats,
  steamUri,
  extraSteamUri,
  storeUri,
  steamExecutable,
  jigsawInstalled,
  battlestateLauncher,
  fileBuild,
  compatibleFile,
};
