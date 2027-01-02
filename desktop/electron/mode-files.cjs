'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { games } = require('./game-catalog.cjs');

const extension = '.hxm';
const maxBytes = 64 * 1024;
const invalidFile = '올바른 HEXSHIFT 모드 파일을 선택하세요.';
const duplicate = '같은 이름의 모드가 있습니다. 다른 이름을 사용하세요.';
const badFolder = '문서 폴더의 HEXSHIFT 게임 폴더를 확인하세요.';
const noLinks = ['ENOTSUP', 'EPERM', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL'];
const reserved = /^(?:con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³]) *(?:\.|$)/i;

function checkName(name) {
  if (typeof name !== 'string' || !name || name.length > 100 || name !== name.trim() ||
      /[<>:"/\\|?*\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]|^\.|\.$/u.test(name) ||
      !name.isWellFormed() || reserved.test(name) || name.toLowerCase().endsWith(extension))
    throw Error('파일에 사용할 수 있는 이름을 100자 이내로 입력하세요.');
  return name;
}

function validKey(key) {
  return key !== 'prototype' && !Object.hasOwn(Object.prototype, key);
}

function checkGame(game, message = '게임을 확인하세요.') {
  if (typeof game !== 'string' || !/^[a-z][a-z0-9_-]{0,48}$/.test(game) || !validKey(game))
    throw Error(message);
  return game;
}

function folderTitle(title) {
  if (typeof title !== 'string' || !title.trim() || !title.isWellFormed() || path.win32.isAbsolute(title) ||
      title.split(/[\\/]/).some(part => part === '..' || part === '.')) throw Error(badFolder);
  // Keep official punctuation visible, e.g. Cities: Skylines → Cities： Skylines.
  const clean = title.replace(/[<>:"/\\|?*]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0))
    .replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/gu, ' ');
  if (!clean.trim()) throw Error(badFolder);
  return reserved.test(clean) ? '_' + clean : clean;
}

function component(title, suffix = '') {
  // A Windows path component permits up to 255 UTF-16 units. Never split
  // a surrogate pair, and keep the entire disambiguating suffix.
  let name = title.slice(0, 255 - suffix.length);
  if (!name.isWellFormed()) name = name.slice(0, -1);
  return (name + suffix).replace(/[ .]+$/g, tail => tail.replaceAll('.', '．').replaceAll(' ', '　'));
}

// Reserve catalog titles first, then resolve library collisions in ID order.
// Cache the result so switching games cannot change a folder's owner.
function gameFolders(root, titleForGame) {
  const folders = new Map(), taken = new Set();
  return game => {
    checkGame(game);
    if (folders.has(game)) return folders.get(game);
    const ids = [...Object.keys(games).sort(), ...(titleForGame.ids?.() ?? []).slice().sort(), game];
    for (const id of ids) {
      if (folders.has(id)) continue;
      let title;
      try { title = folderTitle(titleForGame(checkGame(id))); }
      catch (error) { if (id === game) throw error; continue; }
      let name = component(title);
      const key = () => name.normalize('NFC').toUpperCase();
      let n = 0;
      while (taken.has(key())) {
        name = component(title, ' [' + id + (n ? '-' + n : '') + ']');
        ++n;
      }
      const dir = path.join(root, name);
      if (path.dirname(dir) !== root) throw Error(badFolder);
      folders.set(id, dir);
      taken.add(key());
      if (id === game) break;
    }
    return folders.get(game);
  };
}

function checkValues(values) {
  if (!values || typeof values !== 'object' ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(values))) throw Error(invalidFile);
  const entries = Object.entries(values);
  if (!entries.length || entries.length > 256 ||
      entries.some(([id, n]) => !/^[A-Za-z0-9_-]{1,80}$/.test(id) || !validKey(id) || !Number.isFinite(n)))
    throw Error(invalidFile);
  return Object.fromEntries(entries);
}

async function readBytes(file) {
  const entry = await fs.lstat(file, { bigint: true });
  if (!entry.isFile() || !entry.size || entry.size > maxBytes) throw Error(invalidFile);
  const handle = await fs.open(file, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
  try {
    // Verify the opened file and cap reads even if a file grows during import.
    const stat = await handle.stat({ bigint: true });
    if (!stat.isFile() || stat.ino !== entry.ino || stat.dev !== entry.dev || stat.size !== entry.size)
      throw Error(invalidFile);
    const bytes = Buffer.alloc(Number(stat.size) + 1);
    let used = 0;
    while (used < bytes.length) {
      const { bytesRead } = await handle.read(bytes, used, bytes.length - used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    if (used !== Number(stat.size)) throw Error(invalidFile);
    return { bytes: bytes.subarray(0, used), time: Number(stat.mtimeMs), stat };
  } finally {
    await handle.close();
  }
}

// Publish a completed file without replacing an existing name, including
// another copy of the app saving at the same time. Some volumes lack links.
async function publish(file, bytes) {
  const temp = path.join(path.dirname(file), randomUUID() + '.tmp');
  const output = await fs.open(temp, 'wx', 0o600);
  try {
    try {
      await output.writeFile(bytes);
      await output.sync();
    } finally {
      await output.close();
    }
    try {
      await fs.link(temp, file);
    } catch (error) {
      if (!noLinks.includes(error.code)) throw error;
      await fs.copyFile(temp, file, fs.constants.COPYFILE_EXCL);
    }
  } finally {
    await fs.unlink(temp);
  }
}

async function checkDirectories(root, dir, create = false) {
  // lstat rejects both symlinks and NTFS directory junctions. Never create
  // a child until the parent itself has been checked.
  if (!(await fs.lstat(root)).isDirectory()) throw Error(badFolder);
  if (create) await fs.mkdir(dir, { recursive: true });
  if (!(await fs.lstat(dir)).isDirectory()) throw Error(badFolder);
}

async function moveLegacy(root, dir, source, item) {
  const dest = path.join(dir, item.preset.name + extension);
  await checkDirectories(root, dir, true);
  const before = await fs.lstat(source, { bigint: true });
  if (!before.isFile() || before.dev !== item.stat.dev || before.ino !== item.stat.ino ||
      before.size !== item.stat.size || before.mtimeNs !== item.stat.mtimeNs) throw Error(badFolder);
  // rename would overwrite a conflict. Linking preserves timestamps and
  // lets us recognize a move interrupted before the original was unlinked.
  try {
    await fs.link(source, dest);
  } catch (error) {
    if (error.code === 'EEXIST') {
      const existing = await fs.lstat(dest, { bigint: true });
      if (!existing.isFile() || !existing.ino || existing.dev !== item.stat.dev || existing.ino !== item.stat.ino)
        return;
    } else if (noLinks.includes(error.code)) {
      await publish(dest, item.bytes);
    } else throw error;
  }
  await checkDirectories(root, dir);
  const [old, saved] = await Promise.all([readBytes(source), readBytes(dest)]);
  if (old.stat.dev !== item.stat.dev || old.stat.ino !== item.stat.ino ||
      !old.bytes.equals(item.bytes) || !saved.bytes.equals(item.bytes)) throw Error(badFolder);
  await fs.unlink(source);
}

function createModeFiles(documentsPath, codec, titleForGame = game => games[game]?.title) {
  if (!path.isAbsolute(documentsPath)) throw Error('문서 폴더를 확인하세요.');
  if (typeof codec?.encode !== 'function' || typeof codec.decode !== 'function') throw Error(invalidFile);
  const root = path.resolve(documentsPath, 'HEXSHIFT');
  const directory = gameFolders(root, titleForGame);
  const migrations = new Map();

  async function migrate(game, dir) {
    let retry = false;
    // Snapshot names before moving any files out of the parent directory.
    for (const entry of await fs.readdir(root, { withFileTypes: true })) {
      if (!entry.isFile() || !entry.name.toLowerCase().endsWith(extension)) continue;
      const source = path.join(root, entry.name);
      let item;
      try { item = await read(source); }
      catch (error) {
        if (error.cause?.code) retry = true;
        continue;
      }
      if (item.preset.game !== game) continue;
      try { await moveLegacy(root, dir, source, item); }
      catch (error) { if (!['EEXIST', 'ENOENT'].includes(error.code)) retry = true; }
    }
    if (retry) migrations.delete(game);
  }

  // A background list query must not create empty folders for every title.
  async function prepare(game, create, readFiles = true) {
    const dir = directory(game);
    try {
      if (create) await fs.mkdir(root, { recursive: true });
      if (!(await fs.lstat(root)).isDirectory()) throw Error(badFolder);
      if (readFiles) {
        if (!migrations.has(game)) migrations.set(game, migrate(game, dir));
        await migrations.get(game);
      }
      await checkDirectories(root, dir, create);
      return dir;
    } catch (error) {
      if (!create && error.code === 'ENOENT') return null;
      migrations.delete(game);
      throw Error(badFolder);
    }
  }

  const folder = game => prepare(game, true);
  // Play is allowed to create its folder even with automatic loading off.
  // Migration and decryption wait for an explicit file operation or review.
  const played = game => prepare(game, true, false);

  async function read(file) {
    const { name, ext } = path.parse(file);
    if (ext.toLowerCase() !== extension) throw Error(invalidFile);
    checkName(name);
    const fileData = await readBytes(file).catch(cause => { throw Error(invalidFile, { cause }); });
    const { bytes } = fileData;
    const data = await codec.decode(bytes);
    if (!data || typeof data !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(data)))
      throw Error(invalidFile);
    const game = checkGame(data.game, invalidFile);
    if (data.format !== 'HEXSHIFT' || data.version !== 1 || Object.keys(data).length !== 4)
      throw Error(invalidFile);
    return { preset: { name, game, values: checkValues(data.values) }, ...fileData };
  }

  async function list(game) {
    checkGame(game);
    const matches = [];
    let scanned = 0, invalid = 0;
    const gameDir = await prepare(game, false);
    if (!gameDir) return { presets: [], invalid: 0 };
    const dir = await fs.opendir(gameDir);
    for await (const entry of dir) {
      if (!entry.name.toLowerCase().endsWith(extension)) continue;
      if (++scanned > 512) break;
      try {
        const item = await read(path.join(gameDir, entry.name));
        if (item.preset.game === game) matches.push({ preset: item.preset, time: item.time });
      } catch { ++invalid; }
    }
    matches.sort((a, b) => b.time - a.time || a.preset.name.localeCompare(b.preset.name, 'ko'));
    return { presets: matches.map(item => item.preset), invalid };
  }

  async function store(preset, bytes, importing) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxBytes) throw Error(invalidFile);
    const file = path.join(await folder(preset.game), preset.name + extension);
    try {
      await publish(file, bytes);
    } catch (error) {
      if (error.code !== 'EEXIST') throw Error('모드 파일을 저장할 수 없습니다. 폴더 권한을 확인하세요.');
      if (importing) {
        const existing = await readBytes(file).catch(() => null);
        if (existing?.bytes.equals(bytes)) return preset;
      }
      throw Error(duplicate);
    }
    return preset;
  }

  async function save(game, name, values) {
    const preset = { name: checkName(name), game: checkGame(game), values: checkValues(values) };
    const bytes = await codec.encode({ format: 'HEXSHIFT', version: 1, game, values: preset.values });
    return store(preset, bytes, false);
  }

  async function open(game, name) {
    checkGame(game);
    checkName(name);
    const dir = await prepare(game, false);
    if (!dir) throw Error(invalidFile);
    const { preset } = await read(path.join(dir, name + extension));
    if (preset.game !== game) throw Error('다른 게임의 모드 파일입니다.');
    return preset;
  }

  // Only the main process's native picker supplies this path. The UI receives
  // plain names and numbers, never a filesystem path or a command to execute.
  async function importFile(game, file, verify) {
    checkGame(game);
    if (typeof file !== 'string' || !path.isAbsolute(file) || file.split(/[\\/]/).includes('..') ||
        /^\\\\[?.]\\/.test(file)) throw Error(invalidFile);
    const internal = !path.relative(directory(game), path.dirname(file));
    if (internal) await folder(game);
    if (!internal) {
      const real = await fs.realpath(file).catch(() => null);
      if (!real || path.relative(file, real)) throw Error(invalidFile);
    }
    const { preset, bytes } = await read(file);
    if (preset.game !== game) throw Error('다른 게임의 모드 파일입니다.');
    await verify?.(preset);
    return internal ? preset : store(preset, bytes, true);
  }

  return { played, folder, list, save, importFile, open };
}

module.exports = { createModeFiles, checkName };
