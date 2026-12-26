'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { games, knownGame } = require('./game-catalog.cjs');

// Both the action and its destination belong to the selected module.
// The renderer can request an action, never pass a file system path.
function registerGameTools(options) {
  const { app, shell, handle, state } = options;
  handle('game:tool', async (game, tool) => {
    const spec = knownGame(game) && games[game];
    const importing = tool === 'import-save' && spec?.tool === 'mods' && spec.saveExtension;
    if (!spec || state()?.game !== game || !tool || (!importing && tool !== spec.tool) || !Array.isArray(spec.modFolder)) {
      throw Error('현재 게임에 없는 메뉴입니다.');
    }
    const root = spec.saveExtension ? options.profileRoot : app.getPath('documents');
    if (!root || !path.isAbsolute(root)) throw Error('프로필 폴더를 확인하세요.');
    const target = path.resolve(root, ...spec.modFolder);
    const relative = path.relative(root, target);
    if (!relative || path.isAbsolute(relative) || relative.split(path.sep).includes('..')) {
      throw Error('지정된 모드 폴더를 확인하세요.');
    }
    if (importing) return require('./save-import.cjs').importSaves(options, game, spec, target);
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
