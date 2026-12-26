'use strict';
const path = require('node:path');
const { createUpdater } = require('./updates.cjs');
function registerUpdater({ app, handle, dialog, closing, window, log, broadcast }) {
  const updater = createUpdater({
    directory: path.dirname(process.execPath),
    installed: app.getVersion(),
    enabled: app.isPackaged,
    repo: require('../package.json').updateRepository || '',
    log,
    ask: async (options) => !closing() && (await dialog.showMessageBox(window(), options)).response === 0,
    notify: (data) => {
      if (!closing()) broadcast({ event: 'update', data });
    },
  });
  handle('update:status', () => updater.status());
  handle('update:check', () => updater.check());
  return updater;
}
module.exports = { registerUpdater };
