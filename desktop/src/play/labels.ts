import type { Snapshot, PlayProgress } from '../../shared/types';
export function playLabel(state: Snapshot | null, progress: PlayProgress | null) {
  if (progress)
    return {
      opening: '실행 중',
      launcher: '실행 대기',
      confirm: '확인 대기',
      loading: '로딩 중',
      connecting: '연결 중',
      canceling: '취소 중',
    }[progress.phase];
  if (state?.scanning) return '연결 취소';
  if (state?.connected) return '연결됨';
  return state?.processRunning ? '연결' : '플레이';
}
export function playHint(progress: PlayProgress) {
  const source = progress.source === 'steam' ? 'Steam' : '등록된 실행 파일';
  switch (progress.phase) {
    case 'opening':
      return source + '에서 게임을 실행하고 있습니다.';
    case 'launcher':
      return '게임이 시작되기를 기다리고 있습니다. 런처가 열리면 게임을 실행하세요.';
    case 'confirm':
      return '싱글플레이 전용임을 확인하면 게임을 불러온 뒤 자동으로 연결합니다.';
    case 'loading':
      return '싱글플레이를 불러오면 자동 연결됩니다. 다시 누를 필요가 없습니다.';
    case 'connecting':
      return '게임 버전과 플레이 국가를 확인하고 있습니다.';
    case 'canceling':
      return '자동 연결을 중지하고 있습니다.';
  }
}
