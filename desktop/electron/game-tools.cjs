'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { games, knownGame } = require('./game-catalog.cjs');

// Both the action and its destination belong to the selected module.
// The renderer can request an action, never pass a file system path.
function registerGameTools({ app, shell, handle, state }) {
  handle('game:tool', async (game, tool) => {
    const spec = knownGame(game) && games[game];
    if (!spec || state()?.game !== game || !tool || tool !== spec.tool || !Array.isArray(spec.modFolder)) {
      throw Error('현재 게임에 없는 메뉴입니다.');
    }
    const root = app.getPath('documents');
    const target = path.resolve(root, ...spec.modFolder);
    const relative = path.relative(root, target);
    if (!relative || path.isAbsolute(relative) || relative.split(path.sep).includes('..')) {
      throw Error('지정된 모드 폴더를 확인하세요.');
    }
    if (tool === 'leaders') {
      require('./eu4-leaders.cjs').installLeaders(target);
      return;
    }
    if (tool !== 'mods' || !fs.statSync(target, { throwIfNoEntry: false })?.isDirectory()) {
      throw Error('내부 모드 폴더가 없습니다.');
    }
    const error = await shell.openPath(target);
    if (error) throw Error(error);
  });
}

module.exports = { registerGameTools };
