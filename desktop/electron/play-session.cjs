// A single explicit Play request follows the selected game through the store launcher.
// Progress is driven by the existing engine heartbeat, even with the window minimized.
const { knownGame, isTrainer } = require('./game-catalog.cjs');
function createPlaySession({ state, checkProcess, prepareLaunch, request, progress, notice, now = Date.now }) {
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
    if (!job.attempt && !job.tries) {
      finish(job);
      return;
    }
    phase(job, 'canceling');
    job.canceling = Promise.resolve()
      .then(() => request('disconnect', {}))
      .finally(() => finish(job));
    return job.canceling;
  }
  async function tick(s = state()) {
    const job = current;
    if (!job || job.phase === 'canceling') return;
    if (!s || s.game !== job.game || s.connected) {
      finish(job);
      return;
    }
    if (job.attempt) return;
    if (now() >= job.until) {
      if (job.tries) {
        phase(job, 'canceling');
        try { await request('disconnect', {}); }
        catch (error) { return finish(job, error.message); }
      }
      finish(
        job,
        job.pid
          ? '로딩 대기 시간이 지났습니다. 게임을 불러온 뒤 다시 연결하세요.'
          : '게임 실행 대기 시간이 지났습니다. Steam과 게임 런처를 확인하세요.'
      );
      return;
    }
    if (job.preparing) return;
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
      // The single-player option is an app preference, not a process signal.
      // Only an explicit Play on a verified trainer PID can request it.
      if (!s.offline) {
        if (job.tries) return finish(job);
        const prepared = await request('setPreferences', { offline: true });
        if (current !== job || job.canceling) return;
        if (!prepared?.offline || prepared.game !== job.game || !prepared.processRunning ||
            prepared.processId !== job.pid || prepared.connected || prepared.scanning || prepared.busy)
          throw Error('게임 상태가 변경되었습니다. 다시 플레이를 눌러 주세요.');
      }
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
    const job = {
      game,
      source,
      auto,
      wasRunning: false,
      preparing: true,
      until: now() + 10 * 60_000,
      pid: 0,
      next: 0,
      tries: 0,
      attempt: false,
    };
    current = job;
    // Reserve the request before awaiting anything. An engine heartbeat can
    // arrive during either check, including the one sent by the check itself.
    const active = () => current === job && state()?.game === game;
    const inspect = async () => {
      const latest = await checkProcess(game);
      if (!active()) return null;
      if (!latest || latest.game !== game || latest.connected || latest.busy || latest.scanning ||
          typeof latest.processRunning !== 'boolean' || !Number.isSafeInteger(latest.processId) ||
          (latest.processRunning ? latest.processId <= 0 : latest.processId !== 0))
        throw Error('게임 실행 상태를 확인할 수 없습니다.');
      return latest;
    };
    phase(job, 'checking');
    try {
      let latest = await inspect(), launch;
      if (!latest || !active()) return finish(job);
      if (!latest.processRunning) {
        launch = await prepareLaunch(game, source, active, job.auto);
        if (!active()) return finish(job);
        // Steam discovery and changing the selected executable are asynchronous.
        // Check again immediately before opening the URL or the local file.
        latest = await inspect();
        if (!latest || !active()) return finish(job);
      }
      job.wasRunning = latest.processRunning;
      if (!job.wasRunning) {
        if (!launch) {
          finish(job);
          return 'source';
        }
        phase(job, 'opening');
        await launch();
        if (!active()) return finish(job);
      }
      // The process was confirmed running or the launch request succeeded.
      void session.onPlayed?.(game);
      job.preparing = false;
      void tick(latest);
    } catch (error) {
      if (current === job) {
        finish(job);
        throw error;
      }
    }
  }
  const session = { start, cancel, tick, status, clear: () => finish(current), onPlayed: null };
  return session;
}
module.exports = { createPlaySession };
