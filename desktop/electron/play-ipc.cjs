'use strict';
const fs = require('node:fs');
const { gameExecutable } = require('./preferences.cjs');
const { games, isTrainer } = require('./game-catalog.cjs');
const { assistedLaunch } = require('./assisted-launch.cjs');
const { steamExecutable, gameInfo, steamUri } = require('./game-info.cjs');

function registerPlay({ handle, state, closing, broadcast, engine, preferences, dialog, shell, mainWindow }) {
  const playSession = require('./play-session.cjs').createPlaySession({
    state,
    checkProcess: (game) => engine.request('checkGameProcess', { game }),
    request: (method, params) => engine.request(method, params),
    progress: (data) => broadcast({ event: 'play', data }),
    notice: (message) =>
      broadcast({ event: 'notice', data: { heading: '자동 연결 중지', message, error: true } }),
    async prepareLaunch(game, source, valid, auto) {
      const opts = preferences.get();
      const local = source === 'local';
      const target = local ? opts.customFiles[game] : await steamExecutable(game);
      const installed = await gameInfo();
      if (!valid() || closing()) return;
      if (local ? !target || (!opts.localGames.includes(game) && installed[game]?.installed)
                : !installed[game]?.installed) return;
      const url = local ? null : steamUri(game, installed);
      if (target) {
        gameExecutable(game, target);
        if (!fs.statSync(target).isFile()) throw Error('게임 실행 파일을 다시 선택하세요.');
        if (state().settings.paths?.[game]?.toLowerCase() !== target.toLowerCase()) {
          await engine.request('setGamePath', { game, path: target });
        }
      }
      const assisted = auto && games[game]?.assistedLaunch && valid() && !closing()
        ? await assistedLaunch(game, target, local, engine) : null;
      return async () => {
        if (!valid() || closing()) return;
        if (assisted) return assisted();
        if (local) {
          const error = await shell.openPath(target);
          if (error) throw Error(error);
        } else await shell.openExternal(url);
      };
    },
  });
  handle('game:play', (game, source, auto) => {
    if (closing()) throw Error('앱을 종료하는 중입니다.');
    return playSession.start(game, source, auto);
  });
  handle('game:cancel-play', () => playSession.cancel());
  handle('game:play-status', () => playSession.status());
  async function selectPath(game, file) {
    const lastState = state();
    if (
      !isTrainer(game) ||
      !file ||
      lastState?.game !== game ||
      lastState.connected ||
      lastState.processRunning ||
      playSession.status()
    )
      throw new Error('현재 게임을 종료한 후 다시 선택하세요.');
    gameExecutable(game, file);
    const result = await engine.request('setGamePath', { game, path: file });
    if (isTrainer(game)) {
      const opts = preferences.get();
      preferences.patch({
        customFiles: { ...opts.customFiles, [game]: file },
        localGames: [...opts.localGames, game],
      });
    }
    return result;
  }
  handle('game:drop-path', selectPath);
  handle('game:pick-path', async (game) => {
    const filename = gameExecutable(game);
    const result = await dialog.showOpenDialog(mainWindow, {
      title: '게임 실행 파일 선택',
      properties: ['openFile'],
      filters: [{ name: filename, extensions: ['exe'] }],
    });
    return result.canceled ? null : selectPath(game, result.filePaths[0]);
  });
  return playSession;
}
module.exports = { registerPlay };
