'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const extension = '.hxm';
const maxBytes = 64 * 1024;
const invalidFile = '올바른 HEXSHIFT 모드 파일을 선택하세요.';
const duplicate = '같은 이름의 모드가 있습니다. 다른 이름을 사용하세요.';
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
    return { bytes: bytes.subarray(0, used), time: Number(stat.mtimeMs) };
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
      if (!['ENOTSUP', 'EPERM', 'EOPNOTSUPP', 'ENOSYS', 'EINVAL'].includes(error.code)) throw error;
      await fs.copyFile(temp, file, fs.constants.COPYFILE_EXCL);
    }
  } finally {
    await fs.unlink(temp);
  }
}

function createModeFiles(documentsPath, codec) {
  if (!path.isAbsolute(documentsPath)) throw Error('문서 폴더를 확인하세요.');
  if (typeof codec?.encode !== 'function' || typeof codec.decode !== 'function') throw Error(invalidFile);
  const root = path.resolve(documentsPath, 'HEXSHIFT');

  async function folder() {
    try {
      await fs.mkdir(root, { recursive: true });
      if ((await fs.lstat(root)).isDirectory()) return root;
    } catch { /* unavailable or occupied */ }
    throw Error('문서 폴더의 HEXSHIFT 폴더를 확인하세요.');
  }

  async function read(file) {
    const { name, ext } = path.parse(file);
    if (ext.toLowerCase() !== extension) throw Error(invalidFile);
    checkName(name);
    const { bytes, time } = await readBytes(file).catch(() => { throw Error(invalidFile); });
    const data = await codec.decode(bytes);
    if (!data || typeof data !== 'object' || ![Object.prototype, null].includes(Object.getPrototypeOf(data)))
      throw Error(invalidFile);
    const game = checkGame(data.game, invalidFile);
    if (data.format !== 'HEXSHIFT' || data.version !== 1 || Object.keys(data).length !== 4)
      throw Error(invalidFile);
    return { preset: { name, game, values: checkValues(data.values) }, bytes, time };
  }

  async function list(game) {
    checkGame(game);
    const matches = [];
    let scanned = 0, invalid = 0;
    const dir = await fs.opendir(await folder());
    for await (const entry of dir) {
      if (!entry.name.toLowerCase().endsWith(extension)) continue;
      if (++scanned > 512) break;
      try {
        const item = await read(path.join(root, entry.name));
        if (item.preset.game === game) matches.push({ preset: item.preset, time: item.time });
      } catch { ++invalid; }
    }
    matches.sort((a, b) => b.time - a.time || a.preset.name.localeCompare(b.preset.name, 'ko'));
    return { presets: matches.map(item => item.preset), invalid };
  }

  async function store(preset, bytes, importing) {
    if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > maxBytes) throw Error(invalidFile);
    const file = path.join(await folder(), preset.name + extension);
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
    const { preset } = await read(path.join(await folder(), name + extension));
    if (preset.game !== game) throw Error('다른 게임의 모드 파일입니다.');
    return preset;
  }

  // Only the main process's native picker supplies this path. The UI receives
  // plain names and numbers, never a filesystem path or a command to execute.
  async function importFile(game, file, verify) {
    checkGame(game);
    if (typeof file !== 'string' || !path.isAbsolute(file) || file.split(/[\\/]/).includes('..') ||
        /^\\\\[?.]\\/.test(file)) throw Error(invalidFile);
    const internal = !path.relative(root, path.dirname(file));
    if (internal) await folder();
    if (!internal) {
      const real = await fs.realpath(file).catch(() => null);
      if (!real || path.relative(file, real)) throw Error(invalidFile);
    }
    const { preset, bytes } = await read(file);
    if (preset.game !== game) throw Error('다른 게임의 모드 파일입니다.');
    await verify?.(preset);
    return internal ? preset : store(preset, bytes, true);
  }

  return { folder, list, save, importFile, open };
}

module.exports = { createModeFiles };
