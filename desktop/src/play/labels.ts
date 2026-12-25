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
      return source + '에서 실행 중';
    case 'launcher':
      return '게임 실행 대기 중';
    case 'confirm':
      return '싱글플레이 확인 대기 중';
    case 'loading':
      return '싱글플레이 로딩 후 자동 연결';
    case 'connecting':
      return '게임 버전과 국가 확인 중';
    case 'canceling':
      return '자동 연결 취소 중';
  }
}
