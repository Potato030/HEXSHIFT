'use strict';
const path = require('node:path');
const { recordingEnabled } = require('./desktop-features.cjs');
const fs = require('node:fs');
function createWindow({
  BrowserWindow,
  dataRoot,
  engineRoot,
  appRoot,
  identity,
  preferences,
  log,
  broadcast,
  safeClose,
  quitting,
  closing,
  updater,
  handle,
}) {
  let saved = {};
  try {
    saved = JSON.parse(fs.readFileSync(path.join(dataRoot, 'desktop-window.json'), 'utf8'));
  } catch {}
  const mainWindow = new BrowserWindow({
    width: Math.max(1000, Math.min(saved.width || 1440, 2400)),
    height: Math.max(650, Math.min(saved.height || 900, 1600)),
    minWidth: 960,
    minHeight: 620,
    show: false,
    backgroundColor: '#0e1114',
    title: identity.name,
    icon: path.join(engineRoot, 'resources', 'icons', 'hexshift.ico'),
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#11171b', symbolColor: '#cbd3d9', height: 40 },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      additionalArguments: [recordingEnabled ? '--hexshift-recording=on' : '--hexshift-recording=off'],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
    },
  });
  mainWindow.setAlwaysOnTop(preferences.get().alwaysOnTop);
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    log('Renderer exited ' + details.reason);
    broadcast({
      event: 'engineError',
      data: { message: '화면 프로세스가 종료되었습니다. 앱을 다시 열어 주세요.' },
    });
    safeClose();
  });
  mainWindow.on('close', (event) => {
    if (quitting()) return;
    event.preventDefault();
    if (preferences.get().minimizeOnClose && updater?.status().status !== 'installing' && !closing()) {
      mainWindow.minimize();
      return;
    }
    const bounds = mainWindow.getNormalBounds();
    try {
      fs.mkdirSync(dataRoot, { recursive: true });
      fs.writeFileSync(
        path.join(dataRoot, 'desktop-window.json'),
        JSON.stringify({ ...bounds, maximized: mainWindow.isMaximized() })
      );
    } catch {}
    safeClose();
  });
  mainWindow.once('ready-to-show', () => {
    if (saved.maximized !== false) mainWindow.maximize();
    mainWindow.show();
  });
  mainWindow.loadFile(path.join(appRoot, 'dist', 'index.html'));
  handle('window:action', (action) => {
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') mainWindow.close();
    else if (action === 'quit') return safeClose();
    else throw new Error('알 수 없는 창 요청');
  });
  return mainWindow;
}
module.exports = { createWindow };
