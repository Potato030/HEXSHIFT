'use strict';

const { games, isTrainer, knownGame } = require('./game-catalog.cjs');
const { createModeFiles } = require('./mode-files.cjs');
const { createModeCodec } = require('./mode-codec.cjs');

function persistent(feature) {
  return feature.mode === 'external' && feature.targets == null &&
    (feature.kind === 'toggle' || feature.kind === 'modifier');
}

function validValue(feature, number) {
  return persistent(feature) && Number.isFinite(number) && number >= feature.min && number <= feature.max &&
    (feature.kind === 'toggle' ? number === 0 || number === 1 : number !== 0);
}

function exportValues(snapshot, source, selection) {
  if (!['active', 'saved'].includes(source) || !selection || typeof selection !== 'object' ||
      Array.isArray(selection) || !Object.keys(selection).length) throw Error('내보낼 지속 기능을 선택하세요.');
  const active = source === 'active';
  if (active && (!snapshot.connected || !snapshot.offline || snapshot.scanning || snapshot.resuming))
    throw Error('게임 연결이 바뀌었습니다.');
  // Trust neither editable inputs nor values supplied by the renderer.
  const entries = snapshot.features.filter((f) => f.game === snapshot.game && Object.hasOwn(selection, f.id))
    .map((f) => {
      const value = active ? (f.enabled ? f.appliedValue : undefined) : snapshot.settings.savedModes?.[f.id];
      if (value !== selection[f.id] || !validValue(f, value))
        throw Error('저장할 값이 바뀌었습니다. 목록을 다시 확인하세요.');
      return [f.id, value];
    });
  if (entries.length !== Object.keys(selection).length) throw Error('지원하지 않는 기능이 포함되어 있습니다.');
  return Object.fromEntries(entries);
}

function registerModePresets({ app, handle, state, engine, dialog, mainWindow, shell, closing, log }) {
  const codec = createModeCodec((method, params) => engine.request(method, params));
  let extraTitles = new Map(), files;
  const titleForGame = (id) => games[id]?.title ?? extraTitles.get(id);
  titleForGame.ids = () => [...Object.keys(games), ...extraTitles.keys()];
  function store() {
    return files ??= createModeFiles(app.getPath('documents'), codec, titleForGame);
  }
  function selected(game) {
    const snapshot = state();
    if (closing() || !knownGame(game) || game !== snapshot?.game) throw Error('현재 게임을 확인하세요.');
    return snapshot;
  }
  function presetGame(game) {
    const snapshot = selected(game);
    if (!isTrainer(game) || !snapshot.features.some((f) => f.game === game && persistent(f)))
      throw Error('이 게임에서 저장할 수 있는 지속 기능이 없습니다.');
    return snapshot;
  }
  async function currentFolder(game, verify) {
    verify(game);
    const folder = await store().folder(game);
    verify(game);
    return folder;
  }
  handle('modes:list', async (game) => {
    presetGame(game);
    return store().list(game);
  });
  handle('modes:open', async (game, name) => {
    presetGame(game);
    return store().open(game, name);
  });
  handle('modes:import', async (game) => {
    const choice = await dialog.showOpenDialog(mainWindow, {
      title: '모드 파일 불러오기', defaultPath: await currentFolder(game, presetGame), properties: ['openFile'],
      filters: [{ name: 'HEXSHIFT 모드', extensions: ['hxm'] }],
    });
    if (choice.canceled) return null;
    return store().importFile(game, choice.filePaths[0], ({ values }) => {
      const supported = presetGame(game).features.some((f) =>
        f.game === game && Object.hasOwn(values, f.id) && validValue(f, values[f.id]));
      if (!supported) throw Error('이 게임에서 불러올 수 있는 지속 기능이 없습니다.');
    });
  });
  handle('modes:save', async (preset, source) => {
    const { game, name, values } = preset || {};
    const checked = exportValues(presetGame(game), source, values);
    return store().save(game, name, checked);
  });
  handle('modes:folder', async (game) => {
    const error = await shell.openPath(await currentFolder(game, selected));
    if (error) throw Error('모드 폴더를 열 수 없습니다.');
  });
  return {
    // Titles come from the main process's library, never a renderer-supplied path.
    onLibrary(entries) {
      extraTitles = new Map(entries.map(({ id, title }) => [id, title]));
    },
    async onPlayed(game) {
      // A missing or read-only Documents directory must not interrupt Play.
      try { await store().played(game); }
      catch (error) { log?.('Mode folder (' + game + '): ' + error.message); }
    },
  };
}

module.exports = { registerModePresets };
