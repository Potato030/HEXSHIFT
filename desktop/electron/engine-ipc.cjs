'use strict';
const { validateRequest } = require('./protocol.cjs');
function registerEngine({ handle, engine, playSession, log, broadcast, showNotice, setState, closing = () => false }) {
  let revision = 0;
  function accept(state) {
    if (state.revision < revision) return false;
    revision = state.revision ?? revision;
    setState(state);
    return true;
  }
  engine.on('log', log);
  engine.on('event', (message) => {
    if (message.event === 'heartbeat') {
      if (playSession.status()) void playSession.tick();
      return;
    }
    if (message.event === 'state' && !accept(message.data)) return;
    if (message.event === 'engineError') {
      revision = message.data.revision ?? revision;
      playSession.clear();
      setState(null);
    }
    broadcast(message);
    if (message.event === 'state') void playSession.tick();
    if (message.event === 'notice' && !closing()) showNotice(message.data);
  });
  handle('engine:request', async (method, params) => {
    validateRequest(method, params);
    if (closing()) throw Error('앱을 종료하고 있습니다.');
    // Explicit snapshot retry may revive an exited engine. Never replay
    // a command or automatically restore a previous game session.
    if (method === 'snapshot' && engine.closed) engine.restart();
    if (playSession.status()) {
      if (
        ['selectGame', 'disconnect'].includes(method) ||
        (method === 'setPreferences' && params.offline === false)
      )
        await playSession.cancel();
      if (method === 'connect' || method === 'retryLink') throw Error('자동 연결을 먼저 취소하세요.');
    }
    const result = await engine.request(method, params);
    if (result?.features) accept(result);
    return result;
  });
}
module.exports = { registerEngine };
