'use strict';
const { validateRequest } = require('./protocol.cjs');
function registerEngine({ handle, engine, playSession, log, broadcast, showNotice, setState }) {
  engine.on('log', log);
  engine.on('event', (message) => {
    if (message.event === 'state') setState(message.data);
    if (message.event === 'engineError') playSession.clear();
    broadcast(message);
    if (message.event === 'state') void playSession.tick();
    if (message.event === 'notice') showNotice(message.data);
  });
  handle('engine:request', async (method, params) => {
    validateRequest(method, params);
    if (playSession.status()) {
      if (
        ['selectGame', 'disconnect'].includes(method) ||
        (method === 'setPreferences' && params.offline === false)
      )
        await playSession.cancel();
      if (method === 'connect') throw Error('자동 연결을 먼저 취소하세요.');
    }
    const result = await engine.request(method, params);
    if (result?.features) setState(result);
    return result;
  });
}
module.exports = { registerEngine };
