'use strict';

const { spawn } = require('node:child_process');
const path = require('node:path');
const { games } = require('./game-catalog.cjs');
const { findSteam } = require('./game-info.cjs');
const { gameExecutable } = require('./preferences.cjs');

// Resolve the plan before the normal final process check. Only the returned
// callback starts a process. A running game or a plain launch skips this module.
async function assistedLaunch(game, target, local, engine, steam = findSteam, start = spawn) {
  const meta = games[game];
  if (!meta?.assistedLaunch || meta.kind !== 'trainer' || !target)
    throw Error('게임 설치 위치를 확인하세요.');
  gameExecutable(game, target);
  const { args } = await engine.request('prepareGameLaunch', { game });
  if (!Array.isArray(args) || !args.length ||
      args.some((s) => typeof s !== 'string' || !s.startsWith('-') || /[\0\r\n"]/.test(s)))
    throw Error('게임 실행 설정을 확인하세요.');
  const file = local ? target : path.win32.join(await steam(), 'steam.exe');
  const argv = local ? args : ['-applaunch', meta.steamId, ...args];
  return () => new Promise((resolve, reject) => {
    const child = start(file, argv, {
      cwd: path.win32.dirname(file), shell: false, detached: true, stdio: 'ignore',
    });
    child.once('error', () => reject(Error('게임 실행 파일과 설치 위치를 확인하세요.')));
    child.once('spawn', () => {
      child.unref();
      resolve();
    });
  });
}

module.exports = { assistedLaunch };
