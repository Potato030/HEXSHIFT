'use strict';

const { isTrainer } = require('./game-catalog.cjs');
const { createModeFiles } = require('./mode-files.cjs');
const { createModeCodec } = require('./mode-codec.cjs');

function validValue(feature, number) {
  return feature.mode === 'external' && feature.targets == null &&
    Number.isFinite(number) && number >= feature.min && number <= feature.max &&
    (feature.kind === 'toggle' ? number === 0 || number === 1 : feature.kind === 'modifier' && number !== 0);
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

function registerModePresets({ app, handle, state, engine, dialog, mainWindow, shell, closing }) {
  const codec = createModeCodec((method, params) => engine.request(method, params));
  const files = createModeFiles(app.getPath('documents'), codec);
  function current(game) {
    const snapshot = state();
    if (closing() || !isTrainer(game) || game !== snapshot?.game) throw Error('현재 게임을 확인하세요.');
    return snapshot;
  }
  handle('modes:list', async (game) => {
    current(game);
    return files.list(game);
  });
  handle('modes:open', async (game, name) => {
    current(game);
    return files.open(game, name);
  });
  handle('modes:import', async (game) => {
    current(game);
    const choice = await dialog.showOpenDialog(mainWindow, {
      title: '모드 파일 불러오기', defaultPath: await files.folder(), properties: ['openFile'],
      filters: [{ name: 'HEXSHIFT 모드', extensions: ['hxm'] }],
    });
    if (choice.canceled) return null;
    return files.importFile(game, choice.filePaths[0], ({ values }) => {
      const supported = current(game).features.some((f) =>
        f.game === game && Object.hasOwn(values, f.id) && validValue(f, values[f.id]));
      if (!supported) throw Error('이 게임에서 불러올 수 있는 지속 기능이 없습니다.');
    });
  });
  handle('modes:save', async (preset, source) => {
    const { game, name, values } = preset || {};
    return files.save(game, name, exportValues(current(game), source, values));
  });
  handle('modes:folder', async () => {
    const error = await shell.openPath(await files.folder());
    if (error) throw Error('모드 폴더를 열 수 없습니다.');
  });
}

module.exports = { registerModePresets };
