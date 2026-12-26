const { app, BrowserWindow, ipcMain, dialog, shell, screen, Menu, desktopCapturer } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { EngineClient } = require('./engine-client.cjs');
let updater;
const appRoot = path.resolve(__dirname, '..');
const engineRoot = app.isPackaged
  ? path.join(process.resourcesPath, 'engine')
  : path.resolve(appRoot, '../build/desktop');
const { appIdentity, migrateSettings } = require('./app-identity.cjs');
const testBuild = app.isPackaged && !!require('../package.json').developmentVersion;
const identity = appIdentity(process.env.LOCALAPPDATA || app.getPath('appData'), testBuild);
app.setName(identity.name);
app.setAppUserModelId(testBuild ? 'HEXSHIFT.TEST.Desktop' : 'HEXSHIFT.Desktop');
app.setPath('userData', identity.userData);
if (testBuild) app.setPath('sessionData', identity.userData);
const dataRoot = identity.dataRoot;
const { createPreferences } = require('./preferences.cjs');
const { createNotices } = require('./notices.cjs');
const { createWindow } = require('./desktop-window.cjs');
const { registerEngine } = require('./engine-ipc.cjs');
const { registerLibrary } = require('./library-ipc.cjs');
const { registerPlay } = require('./play-ipc.cjs');
const { registerUpdater } = require('./update-ipc.cjs');
const { registerPreferences } = require('./preferences-ipc.cjs');
const { registerGameTools } = require('./game-tools.cjs');
const preferences = createPreferences(dataRoot);
let mainWindow,
  engine,
  lastState,
  quitting = false,
  closing = false,
  recording,
  playSession;
function broadcast(message) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('engine:event', message);
}
function log(message) {
  try {
    fs.mkdirSync(dataRoot, { recursive: true });
    fs.appendFileSync(path.join(dataRoot, 'desktop.log'), new Date().toISOString() + ' ' + message + '\n');
  } catch {}
}
function senderAllowed(event) {
  return (
    mainWindow &&
    !mainWindow.isDestroyed() &&
    event.sender === mainWindow.webContents &&
    event.senderFrame === mainWindow.webContents.mainFrame
  );
}
function handle(name, callback) {
  ipcMain.handle(name, async (event, ...args) => {
    if (!senderAllowed(event)) throw new Error('허용되지 않은 창입니다.');
    return callback(...args);
  });
}

const state = () => lastState;
const isClosing = () => closing;
const showNotice = createNotices({ preferences, BrowserWindow, screen, engineRoot, state });

async function safeClose() {
  if (closing) return;
  closing = true;
  try {
    if (recording?.active() && mainWindow && !mainWindow.isDestroyed()) {
      broadcast({ event: 'stopRecording' });
      for (let attempt = 0; attempt < 100 && recording.active(); attempt++)
        await new Promise((done) => setTimeout(done, 50));
      if (recording.active()) {
        closing = false;
        dialog.showErrorBox('녹화 종료 확인', '열린 창을 확인하고 녹화 저장이 끝나면 다시 종료하세요.');
        return;
      }
    }
    playSession?.clear();
    if (engine) await engine.shutdown();
    try {
      await updater?.close();
    } catch (error) {
      log('Update install failed: ' + error.message);
      dialog.showErrorBox(
        '업데이트 설치 실패',
        '기존 버전을 유지합니다. 설치 폴더의 쓰기 권한과 여유 공간을 확인하세요.'
      );
    }
    quitting = true;
    app.quit();
  } catch (error) {
    closing = false;
    log(error.stack || error.message);
    dialog.showErrorBox(
      'HEXSHIFT 종료 확인 필요',
      '치트 엔진 정리를 확인하지 못했습니다. 게임 상태를 확인하고 다시 종료하세요.\n' + error.message
    );
  }
}
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });
  app
    .whenReady()
    .then(() => {
      Menu.setApplicationMenu(null);
      try {
        migrateSettings(identity);
      } catch (error) {
        log('Settings migration failed: ' + error.message);
      }
      updater = registerUpdater({
        app,
        handle,
        dialog,
        closing: isClosing,
        window: () => mainWindow,
        log,
        broadcast,
      });
      mainWindow = createWindow({
        BrowserWindow,
        dataRoot,
        engineRoot,
        appRoot,
        identity,
        preferences,
        log,
        broadcast,
        safeClose,
        quitting: () => quitting,
        closing: isClosing,
        updater,
        handle,
      });
      registerPreferences({ handle, preferences, mainWindow, showNotice });
      registerLibrary({
        handle,
        engineRoot,
        preferences,
        shell,
        locked: () => closing || playSession?.status(),
      });
      registerGameTools({
        app, shell, handle, state, dialog, mainWindow, broadcast, profileRoot: identity.root,
        prepareSaves: (game) => engine.request('prepareSaveFolder', { game }),
      });
      recording = require('./desktop-features.cjs').configureRecording({
        win: mainWindow,
        app,
        handle,
        desktopCapturer,
        dialog,
        state,
      });
      mainWindow.once('show', () => {
        void updater.check();
      });
      const exe = path.join(engineRoot, 'HEXSHIFT.Engine.exe');
      engine = new EngineClient(exe, ['--root', engineRoot, '--data', dataRoot], { cwd: engineRoot });
      playSession = registerPlay({
        handle,
        state,
        closing: isClosing,
        broadcast,
        engine,
        preferences,
        dialog,
        shell,
        mainWindow,
      });
      registerEngine({
        handle,
        engine,
        playSession,
        log,
        broadcast,
        showNotice,
        setState: (value) => {
          lastState = value;
        },
      });
      handle('assets:root', () => pathToFileURL(path.join(engineRoot, 'resources') + path.sep).href);
    })
    .catch((error) => {
      log(error.stack || error.message);
      dialog.showErrorBox('HEXSHIFT 시작 오류', error.message);
      quitting = true;
      app.quit();
    });
  app.on('before-quit', (event) => {
    if (!quitting) {
      event.preventDefault();
      safeClose();
    }
  });
  app.on('window-all-closed', () => {
    if (!quitting) safeClose();
  });
}
