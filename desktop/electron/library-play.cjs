'use strict';
const path = require('node:path');
const { promisify } = require('node:util');
const execFile = promisify(require('node:child_process').execFile);

// Launch-only entries never open a trainer session. Check just the selected
// Steam app flag or a known Windows image, without exposing a process list.
async function libraryRunning(id, exec = execFile) {
  const system = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32');
  const options = { windowsHide: true, timeout: 3000 };
  const steamId = /^steam_([1-9]\d{0,9})$/.exec(id)?.[1];
  if (steamId) {
    try {
      const { stdout } = await exec(
        path.join(system, 'reg.exe'),
        ['query', 'HKCU\\Software\\Valve\\Steam\\Apps\\' + steamId, '/v', 'Running'],
        options
      );
      const flag = stdout.match(/\bRunning\s+REG_DWORD\s+(0x[\da-f]+|\d+)/i);
      if (flag) return Number(flag[1]) !== 0;
    } catch (error) {
      // Steam may not have created the flag for a newly installed title.
      if (error.code === 1) return false;
    }
    throw Error('Steam 실행 상태를 확인할 수 없습니다.');
  }
  const image = id === 'ms_jigsaw' ? 'Jigsaw.exe' : id === 'bsg_eft' ? 'EscapeFromTarkov.exe' : '';
  if (!image) throw Error('알 수 없는 게임입니다.');
  try {
    const { stdout } = await exec(
      path.join(system, 'tasklist.exe'),
      ['/FI', 'IMAGENAME eq ' + image, '/FO', 'CSV', '/NH'],
      options
    );
    return stdout.toLowerCase().includes('"' + image.toLowerCase() + '"');
  } catch {
    throw Error('게임 실행 상태를 확인할 수 없습니다.');
  }
}

function createLibraryPlay({ prepare, locked, running = libraryRunning, onPlayed, now = Date.now }) {
  const checking = new Set();
  const pending = new Map();
  async function inspect(id, onRunning) {
    if (await running(id)) {
      pending.delete(id);
      void onRunning?.(id);
      return 'running';
    }
    if (pending.get(id) > now()) return 'opening';
    pending.delete(id);
    return 'idle';
  }
  async function start(id) {
    if (locked()) throw Error('진행 중인 실행 요청을 먼저 확인하세요.');
    if (checking.has(id)) return 'opening';
    checking.add(id);
    try {
      const initial = await inspect(id, onPlayed);
      if (initial !== 'idle') return initial;
      const launch = await prepare(id);
      const latest = await inspect(id, onPlayed);
      if (latest !== 'idle') return latest;
      if (locked()) throw Error('게임 실행이 취소되었습니다.');
      await launch();
      void onPlayed?.(id);
      // Store launchers can return before the game reaches the running state.
      pending.set(id, now() + 30000);
      return 'opening';
    } finally {
      checking.delete(id);
    }
  }
  return { start, status: (id) => checking.has(id) ? 'opening' : inspect(id) };
}

module.exports = { createLibraryPlay, libraryRunning };
