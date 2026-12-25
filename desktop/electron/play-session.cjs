// A single explicit Play request follows the selected game through the store launcher.
// Progress is driven by the existing engine heartbeat, even with the window minimized.
const { knownGame, isTrainer } = require('./game-catalog.cjs');
function createPlaySession({ state, launch, request, progress, notice, now = Date.now }) {
  let current = null;
  const status = () =>
    current ? { game: current.game, phase: current.phase, auto: current.auto, source: current.source } : null;
  function phase(job, name) {
    if (current !== job || job.phase === name) return;
    job.phase = name;
    progress(status());
  }
  function finish(job, message) {
    if (!job || current !== job) return;
    current = null;
    progress(null);
    if (message) notice(message);
  }
  async function cancel() {
    const job = current;
    if (!job) return;
    if (job.canceling) return job.canceling;
    if (!job.attempt) {
      finish(job);
      return;
    }
    phase(job, 'canceling');
    job.canceling = Promise.resolve()
      .then(() => request('disconnect', {}))
      .finally(() => finish(job));
    return job.canceling;
  }
  async function tick() {
    const job = current;
    if (!job || job.phase === 'canceling') return;
    const s = state();
    if (!s || s.game !== job.game || s.connected) {
      finish(job);
      return;
    }
    if (job.attempt) return;
    if (now() >= job.until) {
      finish(
        job,
        job.pid
          ? '게임 로딩 대기 시간이 지났습니다. 싱글플레이를 불러온 뒤 연결을 누르세요.'
          : '게임 실행 대기 시간이 지났습니다. Steam과 게임 런처를 확인하세요.'
      );
      return;
    }
    if (job.opening) return;
    if (job.auto && job.confirmed && !s.offline) {
      finish(job);
      return;
    }
    if (s.offline) job.confirmed = true;
    if (job.pid && (!s.processRunning || s.processId !== job.pid)) {
      finish(job, '게임이 종료되거나 변경되어 자동 연결을 중지했습니다.');
      return;
    }
    if (s.processRunning && s.processId > 0 && !job.pid) {
      if (!job.auto) {
        finish(job);
        return;
      }
      job.pid = s.processId;
      job.until = now() + 10 * 60_000;
      job.next = now() + (job.wasRunning ? 0 : 2500);
    }
    if (job.auto && !s.offline) {
      phase(job, 'confirm');
      return;
    }
    if (!job.pid) {
      phase(job, 'launcher');
      return;
    }
    if (s.scanning || s.busy || now() < job.next) {
      phase(job, 'loading');
      return;
    }
    job.attempt = true;
    phase(job, 'connecting');
    try {
      const result = await request('connectWhenReady', { game: job.game, processId: job.pid });
      if (current !== job || job.canceling) return;
      if (result?.connected) {
        finish(job);
        return;
      }
      if (!result?.waiting) {
        finish(job, '연결 상태를 확인할 수 없습니다. 게임에서 저장 파일을 불러온 뒤 다시 연결하세요.');
        return;
      }
      job.next = now() + Math.min(8000, 2500 + 500 * job.tries++);
      phase(job, 'loading');
    } catch (error) {
      if (!job.canceling) finish(job, error.message);
    } finally {
      job.attempt = false;
    }
  }
  async function start(game, source, auto) {
    const s = state();
    if (
      current ||
      !s ||
      s.game !== game ||
      s.busy ||
      s.scanning ||
      s.connected ||
      !knownGame(game) ||
      !['steam', 'local'].includes(source) ||
      typeof auto !== 'boolean'
    )
      throw Error('현재 게임과 실행 상태를 확인하세요.');
    if (!isTrainer(game)) auto = false;
    if (s.processRunning && !auto) throw Error('게임이 이미 실행 중입니다.');
    const job = {
      game,
      source,
      auto,
      confirmed: s.offline,
      wasRunning: s.processRunning,
      opening: !s.processRunning,
      until: now() + 10 * 60_000,
      pid: 0,
      next: 0,
      tries: 0,
      attempt: false,
    };
    current = job;
    phase(job, 'opening');
    try {
      if (job.opening) await launch(game, source, () => job === current);
      if (current !== job) return;
      job.opening = false;
      void tick();
    } catch (error) {
      if (current === job) {
        finish(job);
        throw error;
      }
    }
  }
  return { start, cancel, tick, status, clear: () => finish(current) };
}
module.exports = { createPlaySession };
