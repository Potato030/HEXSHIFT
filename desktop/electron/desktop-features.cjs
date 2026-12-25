'use strict';

// The desktop process owns availability. The preload gets no recording API by default.
const recordingEnabled = false;

function configureRecording(services) {
  if (recordingEnabled) return require('./recording.cjs').registerRecording(services);
  services.win.webContents.session.setDisplayMediaRequestHandler((_request, done) => done(null));
  return null;
}

module.exports = { recordingEnabled, configureRecording };
