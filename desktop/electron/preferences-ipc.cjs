'use strict';
function registerPreferences({ handle, preferences, mainWindow, showNotice }) {
  handle('preferences:get', () => preferences.forDisplay());
  handle('preferences:patch', (delta) => {
    if (delta && Object.hasOwn(delta, 'customFiles')) throw Error('실행 파일 선택 메뉴를 이용하세요.');
    const saved = preferences.patch(delta);
    if (Object.hasOwn(delta, 'alwaysOnTop')) mainWindow.setAlwaysOnTop(saved.alwaysOnTop);
    return saved;
  });
  handle('preferences:preview', () =>
    showNotice({ heading: 'HEXSHIFT', message: '게임 위 알림은 이 위치에 표시됩니다.', error: false }, true)
  );
}
module.exports = { registerPreferences };
