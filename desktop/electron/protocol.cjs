const { knownGame, isTrainer } = require('./game-catalog.cjs');
const METHODS = new Set([
  'snapshot',
  'selectGame',
  'connect',
  'retryLink',
  'disconnect',
  'setValue',
  'setTarget',
  'apply',
  'setEnabled',
  'setHotkey',
  'setPreferences',
  'setPinned',
  'setGamePath',
  'diagnostics',
  'shutdown',
  'setGameHotkeys',
  'resetGameSettings',
  'setModeSave',
  'restoreSavedMode',
  'restorePresetMode',
]);
const PUBLIC_METHODS = new Set([...METHODS].filter((x) => !['setGamePath', 'shutdown'].includes(x)));
function validateRequest(method, params = {}) {
  if (!PUBLIC_METHODS.has(method)) throw new Error('허용되지 않은 요청입니다.');
  if (!params || typeof params !== 'object' || Array.isArray(params))
    throw new Error('요청 형식이 올바르지 않습니다.');
  if (JSON.stringify(params).length > 16384) throw new Error('요청이 너무 큽니다.');
  if (params.game !== undefined && !knownGame(params.game)) throw new Error('지원하지 않는 게임입니다.');
  if (method === 'retryLink' && (
    !isTrainer(params.game) || !Number.isSafeInteger(params.processId) || params.processId <= 0 ||
    typeof params.country !== 'string' || !params.country.trim() ||
    Object.keys(params).some((key) => !['game', 'processId', 'country'].includes(key))
  )) throw new Error('현재 연결된 게임과 국가를 확인하세요.');
  if (method === 'setEnabled' && 'value' in params && (
    !params.game || typeof params.id !== 'string' || !params.id || params.enabled !== true ||
    !Number.isFinite(params.value) || !Number.isSafeInteger(params.processId) || params.processId <= 0 ||
    typeof params.country !== 'string' || !Number.isSafeInteger(params.targetIndex) ||
    params.targetIndex < 0 || params.targetIndex > 63
  )) throw new Error('현재 연결과 적용 대상을 확인하세요.');
  if (method === 'setTarget' && (!params.game || typeof params.id !== 'string' || !params.id.trim() ||
    !Number.isSafeInteger(params.index) || params.index < 0 || params.index > 63 ||
    Object.keys(params).some((key) => !['game', 'id', 'index'].includes(key))))
    throw new Error('적용 대상을 확인하세요.');
  if (method === 'restoreSavedMode' || method === 'restorePresetMode') {
    const preset = method === 'restorePresetMode';
    const fields = ['game', 'id', 'country', 'processId'];
    if (preset) fields.push('value');
    if (!isTrainer(params.game) || typeof params.id !== 'string' || !params.id.trim() ||
        !Number.isSafeInteger(params.processId) || params.processId <= 0 ||
        typeof params.country !== 'string' || !params.country.trim() ||
        (preset && !Number.isFinite(params.value)) ||
        Object.keys(params).some((name) => !fields.includes(name)))
      throw new Error('저장된 연결을 확인하세요.');
  }
  if (
    (method === 'setGameHotkeys' || method === 'setModeSave') &&
    (!params.game || typeof params.enabled !== 'boolean')
  )
    throw new Error('게임 설정을 확인하세요.');
  if (
    method === 'resetGameSettings' &&
    (!params.game || !['hotkeys', 'values', 'pins'].includes(params.section))
  )
    throw new Error('초기화할 항목을 확인하세요.');
  return { method, params };
}
module.exports = { METHODS, PUBLIC_METHODS, validateRequest };
