'use strict';
const path = require('node:path');
const { createUpdater } = require('./updates.cjs');
function registerUpdater({ app, handle, closing, onLaunched, log, broadcast }) {
  const metadata = require('../package.json');
  const development = app.isPackaged ? metadata.developmentVersion :
    require('../scripts/versions.cjs').localVersion(app.getVersion());
  const updater = createUpdater({
    directory: path.dirname(process.execPath),
    installed: development || app.getVersion(),
    enabled: app.isPackaged && !development,
    repo: metadata.updateRepository || '',
    log,
    onLaunched,
    notify: (data) => {
      if (!closing()) broadcast({ event: 'update', data });
    },
  });
  handle('update:status', () => updater.status());
  handle('update:check', () => closing() ? updater.status() : updater.check());
  handle('update:respond', (id, accept) => closing() ? updater.status() : updater.respond(id, accept));
  return updater;
}
module.exports = { registerUpdater };
