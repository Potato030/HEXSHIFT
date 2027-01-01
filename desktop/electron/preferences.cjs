const { settingsFile } = require('./settings-file.cjs');
const { checkName } = require('./mode-files.cjs');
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
  result.modeProfiles = {};
  for (const game of Object.keys(games).filter(isTrainer)) {
    const profile = Object.hasOwn(data, 'modeProfiles') && data.modeProfiles &&
      Object.hasOwn(data.modeProfiles, game) && data.modeProfiles[game];
    if (profile && typeof profile === 'object' && !Array.isArray(profile)) {
      const item = {};
      if (Object.hasOwn(profile, 'enabled') && typeof profile.enabled === 'boolean') item.enabled = profile.enabled;
      // Store only display names, never an arbitrary filesystem location.
      if (Object.hasOwn(profile, 'last')) {
        try { item.last = checkName(profile.last); } catch { /* Ignore a stale or unsafe name. */ }
      }
      if (Object.keys(item).length) result.modeProfiles[game] = item;
    }
    const file = data.customFiles?.[game];
    if (!file) continue;
    try {
      gameExecutable(game, file);
      result.customFiles[game] = file;
    } catch {}
  }
  return result;
}

function createPreferences(directory, log = () => {}) {
  const file = settingsFile(path.join(directory, 'desktop-options.json'), log);
  const locked = '화면 설정 파일을 읽을 수 없어 저장을 중지했습니다. 파일 잠금을 해제하세요.';
  let value = normalize({}), blocked = false, refreshLists = false, warning;
  function load() {
    try {
      const result = file.load();
      value = normalize(result.options);
      warning = result.warning;
      blocked = false;
    } catch (error) {
      if (!blocked) log('Options read: ' + error.message);
      blocked = true;
      warning = locked;
    }
  }
  load();
  return {
    get: () => value,
    async ready() {
      for (const delay of [40, 120, 250]) {
        if (!blocked) break;
        await new Promise(resolve => setTimeout(resolve, delay));
        load();
      }
    },
    forDisplay() {
      if (blocked) load();
      if (!blocked) refreshLists = false;
      return warning ? { ...value, settingsReadOnly: blocked, settingsWarning: warning } : value;
    },
    patch(delta) {
      if (
        !delta ||
        typeof delta !== 'object' ||
        Array.isArray(delta) ||
        Object.keys(delta).some((key) => !Object.hasOwn(value, key)) ||
        JSON.stringify(delta).length > 32768
      )
        throw new Error('설정 형식이 올바르지 않습니다.');
      if (blocked) {
        load();
        if (blocked) throw Error(locked);
        refreshLists = true;
      }
      // A second click can arrive before the renderer receives the real
      // favorites. Keep refusing stale arrays until the next full read.
      if (refreshLists && Object.keys(delta).some(key => lists.includes(key) || key === 'customFiles' || key === 'modeProfiles'))
        throw Error('화면 설정을 다시 읽었습니다. 목록을 확인한 후 다시 시도하세요.');
      const next = normalize({ ...value, ...delta });
      file.save(next);
      value = next;
      refreshLists = false;
      warning = undefined;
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
