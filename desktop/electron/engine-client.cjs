'use strict';
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');
const { createInterface } = require('node:readline');
const { EngineState } = require('./engine-state.cjs');

const timeoutError = (message) => Object.assign(Error(message), { code: 'ENGINE_TIMEOUT' });

class EngineClient extends EventEmitter {
  constructor(executable, args, options = {}) {
    super();
    this.launch = () => spawn(executable, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], ...options });
    this.pending = new Map();
    this.sequence = 0;
    this.revision = 0;
    this.closed = true;
    this.restart();
  }

  restart() {
    if (!this.closed || this.stopping) return;
    const child = this.launch();
    this.process = child;
    this.closed = false;
    this.state = new EngineState();
    this.syncing = false;
    this.exited = new Promise(resolve => {
      let startError;
      child.once('error', error => { startError = error; });
      // 'close' follows the last stdout line, including the shutdown reply.
      child.once('close', (code, signal) => {
        resolve(code);
        if (this.process !== child) return;
        this.closed = true;
        const expected = this.stopping && code === 0;
        const error = startError ?? Error('트레이너 엔진이 종료되었습니다 (' + (code ?? signal) + ').');
        for (const p of this.pending.values()) {
          clearTimeout(p.timer);
          if (expected && p.method === 'shutdown') p.resolve(null);
          else p.reject(error);
        }
        this.pending.clear();
        if (!expected)
          this.emit('event', { event: 'engineError', data: { message: error.message, revision: ++this.revision } });
        else if (!this.stopTask) this.emit('shutdownComplete');
      });
    });
    this.lines = createInterface({ input: child.stdout });
    this.lines.on('line', line => { if (this.process === child) this.receive(line); });
    child.stdin.on('error', error => this.emit('log', error.message));
    child.stderr.on('data', data => this.emit('log', data.toString('utf8')));
  }

  stamp(value) {
    return Array.isArray(value?.features) ? { ...value, revision: ++this.revision } : value;
  }

  receive(line) {
    if (!line.trim()) return;
    let item;
    try { item = JSON.parse(line.replace(/^\uFEFF/, '')); }
    catch { this.emit('log', 'Invalid engine message\n'); return; }
    if (['state', 'statePatch', 'heartbeat'].includes(item.event)) {
      if (!this.state.accept(item)) {
        if (!this.syncing && !this.stopping) {
          this.syncing = true;
          const child = this.process;
          this.request('snapshot').catch(error => this.emit('log', error.message))
            .finally(() => { if (child === this.process) this.syncing = false; });
        }
        return;
      }
      if (item.event === 'heartbeat') this.emit('event', item);
      else this.emit('event', { event: 'state', data: this.stamp(this.state.value) });
      return;
    }
    if (item.event) { this.emit('event', item); return; }
    const pending = this.pending.get(String(item.id));
    if (!pending) return;
    this.pending.delete(String(item.id));
    clearTimeout(pending.timer);
    if (item.ok) pending.resolve(this.stamp(item.result));
    else pending.reject(Error(typeof item.error === 'string' ? item.error : item.error?.message || '엔진 요청에 실패했습니다.'));
  }

  request(method, params = {}, timeout = 45000) {
    if (this.closed) return Promise.reject(Error('트레이너 엔진에 연결되지 않았습니다.'));
    if (this.stopping && method !== 'shutdown') return Promise.reject(Error('엔진을 종료하는 중입니다.'));
    const id = String(++this.sequence);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(timeoutError(method === 'shutdown' ? '엔진이 아직 연결을 정리하고 있습니다.' :
          '응답 확인 시간이 지났습니다. 실행 결과를 확인하기 전에는 반복 적용하지 마세요.'));
      }, timeout);
      this.pending.set(id, { resolve, reject, timer, method });
      this.process.stdin.write(JSON.stringify({ id, method, params }) + '\n', 'utf8', error => {
        if (error) { clearTimeout(timer); this.pending.delete(id); reject(error); }
      });
    });
  }

  shutdown() {
    if (this.stopTask) return this.stopTask;
    if (this.closed) return Promise.resolve();
    this.stopping = true;
    this.stopTask = this.finishShutdown().finally(() => { this.stopTask = null; });
    return this.stopTask;
  }

  async finishShutdown() {
    const progress = setTimeout(() => this.emit('event', {
      event: 'notice', data: { heading: '종료 중', message: '게임 연결을 정리하고 있습니다.', error: false },
    }), 1500);
    let exitTimer;
    try {
      // The engine allows up to 40s for outstanding work to drain.
      if (!this.acknowledged) {
        await this.request('shutdown', {}, 45000);
        this.acknowledged = true;
        if (!this.closed) this.process.stdin.end();
      }
      const code = await Promise.race([
        this.exited,
        new Promise((_, reject) => {
          exitTimer = setTimeout(() => reject(timeoutError('엔진이 아직 종료 중입니다.')), 5000);
        }),
      ]);
      if (code !== 0) throw Error('엔진의 정상 종료를 확인하지 못했습니다.');
    } catch (error) {
      if (error.code !== 'ENGINE_TIMEOUT') this.stopping = false;
      throw error;
    } finally {
      clearTimeout(progress);
      clearTimeout(exitTimer);
    }
  }
}
module.exports = { EngineClient };
