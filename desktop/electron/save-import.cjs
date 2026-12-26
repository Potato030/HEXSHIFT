'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');

// The user chooses the source in a native dialog. The destination is fixed by
// the compiled module. Never read an entire game directory or replace a save.
async function copySave(source, destination, extension) {
  const { name, base, ext } = path.parse(source);
  if (!path.isAbsolute(source) || !name || ext.toLowerCase() !== '.' + extension ||
      /[<>:"|?*\x00-\x1f]/.test(base) || !((await fs.lstat(source)).isFile())) {
    throw Error('저장 파일의 형식을 확인하세요.');
  }
  if (!path.relative(destination, path.dirname(source))) throw Error('이미 가져온 폴더입니다.');
  for (let n = 1; n <= 1000; n++) {
    const file = n === 1 ? base : name + ' (' + n + ')' + ext;
    try {
      await fs.copyFile(source, path.join(destination, file), fs.constants.COPYFILE_EXCL);
      return file;
    } catch (e) {
      if (e.code !== 'EEXIST') throw Error('저장 파일과 폴더의 쓰기 권한을 확인하세요.');
    }
  }
  throw Error('같은 이름의 저장 파일이 너무 많습니다.');
}

async function importSaves({ app, state, dialog, mainWindow, prepareSaves, broadcast }, game, spec, modFolder) {
  const expected = path.resolve(modFolder, '..', 'save games');
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: '세이브 가져오기',
    defaultPath: path.resolve(app.getPath('documents'), ...spec.saveSource),
    filters: [{ name: spec.title, extensions: [spec.saveExtension] }],
    properties: ['openFile', 'multiSelections'],
  });
  if (canceled || !filePaths?.length) return;
  if (state()?.game !== game) throw Error('선택한 게임을 확인하세요.');
  const { folder } = await prepareSaves(game);
  if (state()?.game !== game || !folder || !path.isAbsolute(folder) || path.relative(expected, folder) ||
      !(await fs.lstat(folder)).isDirectory()) {
    throw Error('연동 프로필의 저장 폴더를 확인하세요.');
  }
  let copied = 0;
  let last;
  for (const source of new Set(filePaths)) {
    try {
      last = await copySave(source, folder, spec.saveExtension);
      copied++;
    } catch (error) {
      const detail = error.code ? '저장 파일을 읽을 수 없습니다.' : error.message;
      throw Error((copied ? copied + '개 복사 완료. ' : '') + detail);
    }
  }
  const message = (copied === 1 ? last : copied + '개 파일') + ' 복사 완료';
  broadcast({ event: 'notice', data: { heading: '세이브 가져오기', message, error: false } });
}

module.exports = { importSaves };
