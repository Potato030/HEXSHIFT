'use strict';
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { noticeBounds } = require('./preferences.cjs');
function createNotices({ preferences, BrowserWindow, screen, engineRoot, state }) {
  let toast;
  return function showNotice(notice, preview = false) {
    const lastState = state();
    const options = preferences.get();
    const visible = preview || (lastState?.settings.toasts && !options.mutedToasts.includes(lastState.game));
    const settings = lastState?.settings;
    if (!settings || (!visible && !settings.sound)) return;
    if (toast && !toast.isDestroyed()) toast.close();
    const area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
    const config = {
      ...notice,
      volume: options.volume / 100,
      sound: !!settings.sound && !preview,
      audio: pathToFileURL(
        path.join(engineRoot, 'resources', 'sounds', notice.error ? 'error.wav' : 'execute.wav')
      ).href,
    };
    toast = new BrowserWindow({
      ...noticeBounds(area, options.position),
      frame: false,
      resizable: false,
      show: false,
      focusable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      backgroundColor: '#1a2025',
      webPreferences: {
        preload: path.join(__dirname, 'toast-preload.cjs'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        additionalArguments: ['--hexshift-notice=' + Buffer.from(JSON.stringify(config)).toString('base64')],
      },
    });
    toast.setIgnoreMouseEvents(true);
    const current = toast;
    current.loadFile(path.join(__dirname, 'toast.html'));
    current.once('ready-to-show', () => {
      if (visible && !current.isDestroyed()) current.showInactive();
    });
    setTimeout(() => {
      if (!current.isDestroyed()) current.close();
    }, options.duration * 1000);
  };
}
module.exports = { createNotices };
