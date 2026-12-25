'use strict';
const path = require('node:path');
const { games } = require('./game-catalog.cjs');
const { libraryInfo, storeUri, extraSteamUri, steamExecutable } = require('./game-info.cjs');
const { fileBuild } = require('./build-compatibility.cjs');
const { jigsawInstalled, battlestateLauncher } = require('./other-launchers.cjs');

async function loadLibrary(engineRoot, preferences) {
  const data = await libraryInfo();
  for (const [id, meta] of Object.entries(games)) {
    if (!meta.profile) continue;
    const profile = path.join(engineRoot, 'resources', meta.profile);
    const game = data.games[id];
    if (game.installed) {
      const build = await fileBuild(await steamExecutable(id), profile);
      if (build) Object.assign(game, build);
    }
    const file = preferences.get().customFiles[id];
    if (file) {
      const build = await fileBuild(file, profile);
      if (build) Object.assign(game, { localCompatible: build.compatible, localProfile: build.profile });
    }
  }
  return data;
}
function registerLibrary({ handle, engineRoot, preferences, shell, locked }) {
  handle('game:library', () => loadLibrary(engineRoot, preferences));
  handle('game:store', (game, store) => shell.openExternal(storeUri(game, store)));
  handle('game:play-extra', async (id) => {
    if (locked()) throw Error('진행 중인 실행 요청을 먼저 확인하세요.');
    if (id === 'bsg_eft') {
      const launcher = await battlestateLauncher();
      if (!launcher) throw Error('Battlestate Games 런처 설치를 확인하세요.');
      const error = await shell.openPath(launcher);
      if (error) throw Error(error);
      return;
    }
    if (id === 'ms_jigsaw' && jigsawInstalled()) {
      return new Promise((resolve, reject) =>
        require('node:child_process').execFile(
          path.join(process.env.SystemRoot, 'explorer.exe'),
          ['shell:AppsFolder\\Microsoft.MicrosoftJigsaw_8wekyb3d8bbwe!App'],
          { windowsHide: true },
          (error) => (error && error.code !== 1 ? reject(error) : resolve())
        )
      );
    }
    await shell.openExternal(await extraSteamUri(id));
  });
}
module.exports = { registerLibrary, loadLibrary };
