const fs = require('node:fs');
const path = require('node:path');

const { games, isTrainer, executableName, canonicalGameId } = require('./game-catalog.cjs');

const flags = ['minimizeOnClose', 'alwaysOnTop', 'startInLibrary', 'reduceMotion', 'contrast', 'largeText'];
const lists = [
  'hiddenGames',
  'hiddenKeys',
  'hiddenArt',
  'mutedToasts',
  'favorites',
  'localGames',
  'rememberSolo',
];
const enums = {
  theme: ['mint', 'violet', 'blue', 'amber'],
  position: ['top', 'center', 'bottom'],
  duration: [2, 4, 6, 8],
  libraryLayout: ['list', 'grid'],
  librarySort: ['recent', 'title'],
};

function normalize(input) {
  const data = input && typeof input === 'object' ? input : {};
  const result = {};
  for (const key of flags) result[key] = data[key] === true;
  for (const key of lists) {
    const ids = Array.isArray(data[key]) ? data[key].map(canonicalGameId) : [];
    result[key] = [
      ...new Set(ids.filter((id) => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,49}$/.test(id))),
    ].slice(0, 500);
  }
  for (const [key, choices] of Object.entries(enums)) {
    result[key] = choices.includes(data[key]) ? data[key] : key === 'duration' ? 4 : choices[0];
  }
  result.volume = Number.isFinite(data.volume) ? Math.max(0, Math.min(100, Math.round(data.volume))) : 100;
  result.customFiles = {};
  for (const game of Object.keys(games).filter(isTrainer)) {
    const file = data.customFiles?.[game];
    if (!file) continue;
    try {
      gameExecutable(game, file);
      result.customFiles[game] = file;
    } catch {}
  }
  return result;
}

function createPreferences(directory) {
  const file = path.join(directory, 'desktop-options.json');
  let value;
  try {
    value = normalize(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch {
    value = normalize({});
  }
  return {
    get: () => value,
    patch(delta) {
      if (
        !delta ||
        typeof delta !== 'object' ||
        Array.isArray(delta) ||
        Object.keys(delta).some((key) => !Object.hasOwn(value, key)) ||
        JSON.stringify(delta).length > 32768
      )
        throw new Error('설정 형식이 올바르지 않습니다.');
      const next = normalize({ ...value, ...delta });
      fs.mkdirSync(directory, { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(next), 'utf8');
      fs.renameSync(file + '.tmp', file);
      value = next;
      return value;
    },
  };
}

function noticeBounds(area, position) {
  const width = Math.min(420, area.width - 24),
    height = 106;
  const x = area.x + area.width - width - 24;
  const y =
    position === 'center'
      ? Math.round(area.y + (area.height - height) / 2)
      : position === 'bottom'
        ? area.y + area.height - height - 24
        : area.y + 60;
  return { x, y, width, height };
}

function gameExecutable(game, file) {
  const expected = executableName(game);
  if (
    file !== undefined &&
    (typeof file !== 'string' ||
      !/^[A-Za-z]:[\\/]/.test(file) ||
      path.win32.basename(file).toLowerCase() !== expected.toLowerCase())
  )
    throw new Error(expected + ' 파일을 선택하세요.');
  return expected;
}

module.exports = { createPreferences, normalize, noticeBounds, gameExecutable };
