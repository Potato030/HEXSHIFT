'use strict';
const path = require('node:path');
const { createUpdater } = require('./updates.cjs');
function registerUpdater({ app, handle, dialog, closing, window, log, broadcast }) {
  const metadata = require('../package.json');
  const development = app.isPackaged ? metadata.developmentVersion :
    require('../scripts/versions.cjs').localVersion(app.getVersion());
  const updater = createUpdater({
    directory: path.dirname(process.execPath),
    installed: development || app.getVersion(),
    enabled: app.isPackaged && !development,
    repo: metadata.updateRepository || '',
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
