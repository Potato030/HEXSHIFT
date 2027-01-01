const { app, BrowserWindow, ipcMain, dialog, shell, screen, Menu, desktopCapturer } = require('electron');
const path = require('node:path');
const { appendLog } = require('./local-log.cjs');
const { pathToFileURL } = require('node:url');
const { EngineClient } = require('./engine-client.cjs');
let updater;
const appRoot = path.resolve(__dirname, '..');
const engineRoot = app.isPackaged
  ? path.join(process.resourcesPath, 'bin')
  : path.resolve(appRoot, '../build/desktop');
const assetsRoot = app.isPackaged
  ? path.join(process.resourcesPath, 'app.asar.unpacked', 'assets')
  : path.join(engineRoot, 'resources');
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
const { registerModePresets } = require('./mode-ipc.cjs');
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
  appendLog(dataRoot, message);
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
    updater?.close();
    quitting = true;
    app.quit();
  } catch (error) {
    closing = false;
    log(error.stack || error.message);
    if (mainWindow && !mainWindow.isDestroyed()) {
      broadcast({ event: 'notice', data: { heading: '종료 확인', message: error.message, error: true } });
      return;
    }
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
    .then(async () => {
      Menu.setApplicationMenu(null);
      try {
        migrateSettings(identity);
      } catch (error) {
        log('Settings migration failed: ' + error.message);
      }
      const preferences = createPreferences(dataRoot, log);
      await preferences.ready();
      const showNotice = createNotices({ preferences, BrowserWindow, screen, assetsRoot, state });
      updater = registerUpdater({
        app,
        handle,
        closing: isClosing,
        onLaunched: () => {
          if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
          else return safeClose();
        },
        log,
        broadcast,
      });
      mainWindow = createWindow({
        BrowserWindow,
        dataRoot,
        assetsRoot,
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
      const { onPlayed, onLibrary } = registerModePresets({
        app, handle, state, engine, dialog, mainWindow, shell, closing: isClosing, log,
      });
      registerLibrary({
        handle,
        engineRoot,
        preferences,
        shell,
        onPlayed,
        onLibrary,
        locked: () => closing || playSession?.status(),
      });
      engine.on('shutdownComplete', () => {
        if (!closing && !quitting) void safeClose();
      });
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
        closing: isClosing,
        playSession,
        log,
        broadcast,
        showNotice,
        setState: (value) => {
          lastState = value;
        },
      });
      playSession.onPlayed = onPlayed;
      handle('assets:root', () => pathToFileURL(assetsRoot + path.sep).href);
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
