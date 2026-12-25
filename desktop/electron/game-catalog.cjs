'use strict';
const path = require('node:path');
const { games, library } = require('../shared/catalog.generated.json');

function knownGame(id) {
  return typeof id === 'string' && Object.hasOwn(games, id);
}
function isTrainer(id) {
  return knownGame(id) && games[id].kind === 'trainer';
}
function executableName(id) {
  if (!knownGame(id)) throw new Error('지원하지 않는 게임입니다.');
  return path.posix.basename(games[id].executable);
}

// Favorites and visibility survive a library-only game gaining its own game screen.
const promoted = new Map(Object.entries(games).map(([id, { steamId }]) => ['steam_' + steamId, id]));
function canonicalGameId(id) {
  return promoted.get(id) ?? id;
}
module.exports = { games, library, knownGame, isTrainer, executableName, canonicalGameId };
