'use strict';
const fs = require('node:fs');
const { gameExecutable } = require('./preferences.cjs');
const { isTrainer } = require('./game-catalog.cjs');
const { steamExecutable, gameInfo, steamUri } = require('./game-info.cjs');

function registerPlay({ handle, state, closing, broadcast, engine, preferences, dialog, shell, mainWindow }) {
  const playSession = require('./play-session.cjs').createPlaySession({
    state,
    request: (method, params) => engine.request(method, params),
    progress: (data) => broadcast({ event: 'play', data }),
    notice: (message) =>
      broadcast({ event: 'notice', data: { heading: '자동 연결 중지', message, error: true } }),
    async launch(game, source, valid) {
      const active = () =>
        valid() && !closing() && state()?.game === game && !state().connected && !state().processRunning;
      const opts = preferences.get();
      const local = source === 'local';
      const target = local ? opts.customFiles[game] : await steamExecutable(game);
      const installed = await gameInfo();
      if (local && (!target || (!opts.localGames.includes(game) && installed[game]?.installed)))
        throw Error('먼저 게임 실행 파일을 등록하세요.');
      const url = local ? null : steamUri(game, installed);
      if (!active()) return;
      if (target) {
        gameExecutable(game, target);
        if (!fs.statSync(target).isFile()) throw Error('게임 실행 파일을 다시 선택하세요.');
        if (state().settings.paths?.[game]?.toLowerCase() !== target.toLowerCase()) {
          await engine.request('setGamePath', { game, path: target });
        }
      }
      if (!active()) return;
      if (local) {
        const error = await shell.openPath(target);
        if (error) throw Error(error);
      } else await shell.openExternal(url);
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
