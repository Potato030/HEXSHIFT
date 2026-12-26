'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

function read(file) {
  try {
    return fs.readFileSync(file);
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

function decode(bytes) {
  if (!bytes) return null;
  try {
    const obj = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return obj && typeof obj === 'object' && !Array.isArray(obj) ? obj : null;
  } catch {
    return null;
  }
}

function archive(file) {
  fs.copyFileSync(file, file + '.corrupt-' + randomUUID(), fs.constants.COPYFILE_EXCL);
}

function commit(file, bytes) {
  const temp = file + '.' + randomUUID() + '.tmp';
  try {
    fs.writeFileSync(temp, bytes, { flag: 'wx', flush: true });
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

// Keep the last successfully saved options available even after a single
// edit. A locked primary is never treated as a missing or damaged file.
function settingsFile(file, log) {
  const backup = file + '.bak';
  let original;
  function mirror(bytes) {
    try {
      const old = read(backup);
      if (old?.equals(bytes)) return;
      if (old && !decode(old)) archive(backup);
      commit(backup, bytes);
    } catch (error) {
      log('Options backup: ' + error.message);
    }
  }

  function save(value) {
    const current = read(file);
    if (original === null ? current !== null : !current?.equals(original))
      throw Error('설정 파일이 변경되었습니다. 앱을 다시 열어 주세요.');
    const bytes = Buffer.from(JSON.stringify(value));
    fs.mkdirSync(path.dirname(file), { recursive: true });
    if (!current?.equals(bytes)) commit(file, bytes);
    original = bytes;
    mirror(bytes);
  }

  function load() {
    original = read(file);
    const options = decode(original);
    if (options) {
      mirror(original);
      return { options };
    }
    const previous = read(backup);
    if (!original && !previous) return { options: {} };
    const restored = decode(previous);
    if (original) archive(file);
    save(restored ?? {});
    return {
      options: restored ?? {},
      warning: restored ? '화면 설정을 백업에서 복원했습니다.' : '손상된 화면 설정을 따로 보관하고 기본값을 불러왔습니다.',
    };
  }
  return { load, save };
}

module.exports = { settingsFile };
