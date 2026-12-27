'use strict';

// Keep a private baseline. Command replies are independent of this stream,
// so a delayed response cannot corrupt the next incremental state.
class EngineState {
  constructor() {
    this.value = null;
    this.version = 0;
  }

  accept(item) {
    if (item.event === 'state' && Array.isArray(item.data?.features)) {
      this.value = item.data;
      this.version = item.version;
      return true;
    }
    if (!this.value) return false;
    if (item.event === 'heartbeat') return item.version === this.version;
    if (item.event !== 'statePatch' || item.version !== this.version + 1) return false;
    const { changes, rows } = item.data ?? {};
    if (!changes || !Array.isArray(rows)) return false;
    const features = this.value.features.slice();
    for (const { index, value } of rows) {
      const before = features[index];
      if (!Number.isSafeInteger(index) || !before || before.id !== value?.id || before.game !== value?.game)
        return false;
      features[index] = value;
    }
    this.value = { ...this.value, ...changes, features };
    this.version = item.version;
    return true;
  }
}
module.exports = { EngineState };
