'use strict';
const fs = require('node:fs');
const path = require('node:path');
const limit = 1024 * 1024;

function appendLog(directory, message) {
  try {
    fs.mkdirSync(directory, { recursive: true });
    const file = path.join(directory, 'desktop.log');
    const entry = Buffer.from(new Date().toISOString() + ' ' + String(message).slice(0, 16384) + '\n');
    const size = fs.statSync(file, { throwIfNoEntry: false })?.size || 0;
    if (size + entry.length > limit) {
      const fd = fs.openSync(file, 'r');
      try {
        const bytes = Buffer.alloc(Math.min(size, limit));
        const n = fs.readSync(fd, bytes, 0, bytes.length, Math.max(0, size - limit));
        const start = size > limit ? bytes.indexOf(10) + 1 : 0;
        fs.writeFileSync(file + '.1', bytes.subarray(start, n));
      } finally {
        fs.closeSync(fd);
      }
      fs.writeFileSync(file, entry);
    } else fs.appendFileSync(file, entry);
  } catch {
    // Logging must not make the original failure fatal.
  }
}
module.exports = { appendLog };
