'use strict';
const path = require('node:path');
const { games } = require('./game-catalog.cjs');
const { libraryInfo, storeUri, extraSteamUri, steamExecutable } = require('./game-info.cjs');
const { fileBuild } = require('./build-compatibility.cjs');
const { jigsawInstalled, battlestateLauncher } = require('./other-launchers.cjs');
const { createLibraryPlay } = require('./library-play.cjs');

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
async function prepareExtra(id, shell) {
  if (id === 'bsg_eft') {
    const launcher = await battlestateLauncher();
    if (!launcher) throw Error('Battlestate Games 런처 설치를 확인하세요.');
    return async () => {
      const error = await shell.openPath(launcher);
      if (error) throw Error(error);
    };
  }
  if (id === 'ms_jigsaw' && jigsawInstalled()) {
    return () =>
      new Promise((resolve, reject) =>
        require('node:child_process').execFile(
          path.join(process.env.SystemRoot, 'explorer.exe'),
          ['shell:AppsFolder\\Microsoft.MicrosoftJigsaw_8wekyb3d8bbwe!App'],
          { windowsHide: true },
          (error) => (error && error.code !== 1 ? reject(error) : resolve())
        )
      );
  }
  const url = await extraSteamUri(id);
  return () => shell.openExternal(url);
}
function registerLibrary({ handle, engineRoot, preferences, shell, locked, onLibrary, onPlayed }) {
  let installed = new Set();
  const selected = (id) => {
    if (!installed.has(id)) throw Error('라이브러리의 설치된 게임을 선택하세요.');
    return id;
  };
  const play = createLibraryPlay({ prepare: (id) => prepareExtra(id, shell), locked, onPlayed });
  handle('game:library', async () => {
    const library = await loadLibrary(engineRoot, preferences);
    installed = new Set(library.extra.filter((game) => game.installed).map((game) => game.id));
    onLibrary?.(library.extra);
    return library;
  });
  handle('game:store', (game, store) => shell.openExternal(storeUri(game, store)));
  handle('game:extra-status', (id) => play.status(selected(id)));
  handle('game:play-extra', (id) => play.start(selected(id)));
}
module.exports = { registerLibrary, loadLibrary };
