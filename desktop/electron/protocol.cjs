const METHODS = new Set(['snapshot','selectGame','connect','disconnect','setValue','apply','setEnabled','setHotkey','setPreferences','setPinned','setGamePath','diagnostics','shutdown']);
const PUBLIC_METHODS = new Set([...METHODS].filter(x => !['setGamePath','shutdown'].includes(x)));
function validateRequest(method, params = {}) {
  if (!PUBLIC_METHODS.has(method)) throw new Error('허용되지 않은 요청입니다.');
  if (!params || typeof params !== 'object' || Array.isArray(params)) throw new Error('요청 형식이 올바르지 않습니다.');
  if (JSON.stringify(params).length > 16384) throw new Error('요청이 너무 큽니다.');
  if (params.game !== undefined && !['eu5','eu4','elden'].includes(params.game)) throw new Error('지원하지 않는 게임입니다.');
  return {method, params};
}
module.exports = {METHODS,PUBLIC_METHODS,validateRequest};
