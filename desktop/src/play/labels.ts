import type { Snapshot, PlayProgress } from '../../shared/types';

type ConnectionStatus = {
  ready: boolean;
  label: string;
  retry?: Pick<Snapshot, 'game' | 'processId' | 'country'>;
};

export function playReady(state: Snapshot | null) {
  return !!state?.connected && state.processRunning && state.processId > 0 && state.offline && !state.scanning && !state.resuming &&
    state.features.some((row) =>
      row.game === state.game && row.mode === 'external' &&
      row.status !== 'experimental-validation-hold' && row.ready
    );
}

export function connectionStatus(state: Snapshot | null, progress: PlayProgress | null): ConnectionStatus {
  if (progress || state?.resuming) return { ready: false, label: playLabel(state, progress) };
  if (playReady(state)) {
    if (state?.buildProfile?.resourceIds || state?.canRetryLink) {
      const rows = state.features.filter((f) => f.game === state.game && f.mode === 'external');
      const ready = rows.filter((f) => f.ready && f.status !== 'experimental-validation-hold').length;
      if (ready < rows.length) {
        const status: ConnectionStatus = { ready: true, label: `연결됨 ${ready}/${rows.length}` };
        const { game, processId, country } = state;
        if (state.canRetryLink && !state.busy && Number.isSafeInteger(processId) && country?.trim())
          status.retry = { game, processId, country };
        return status;
      }
    }
    return { ready: true, label: '연결됨' };
  }
  return { ready: false, label: state?.connected || state?.scanning ? '연결 중' : '' };
}

export function endPlayLabel(state: Snapshot | null, progress: PlayProgress | null) {
  if (state?.resuming && !progress) return '재연결 취소';
  if (state?.connected) return '치트 연결 해제';
  return progress?.auto === false ? '실행 대기 취소' : '연결 대기 취소';
}

export function playLabel(state: Snapshot | null, progress: PlayProgress | null) {
  if (progress)
    return {
      checking: '로딩 중',
      opening: '실행 중',
      launcher: '실행 중',
      loading: '로딩 중',
      connecting: '로딩 중',
      canceling: '취소 중',
    }[progress.phase];
  if (state?.resuming) return '재연결 중';
  if (playReady(state)) return '플레이 중';
  if (state?.scanning || state?.connected) return '로딩 중';
  return '플레이';
}
export function playHint(progress: PlayProgress) {
  const source = progress.source === 'steam' ? 'Steam' : '등록된 실행 파일';
  switch (progress.phase) {
    case 'checking':
      return '게임 실행 상태 확인 중';
    case 'opening':
      return source + '에서 실행 중';
    case 'launcher':
      return '게임 실행 대기 중';
    case 'loading':
      return '로딩 후 자동 연결';
    case 'connecting':
      return '치트 연결 중';
    case 'canceling':
      return '자동 연결 취소 중';
  }
}
