'use strict';
const {execFileSync} = require('node:child_process');
const {validVersion, newer} = require('../electron/updates.cjs');

// Stable versions are GitHub releases. A development tag is never an update.
function nextStable(current) {
  if (!validVersion(current)) throw Error('Invalid stable version');
  const parts = current.split('.').map(Number);
  for (let i = 2; i >= 0; i--) {
    if (++parts[i] <= 65535) return parts.join('.');
    parts[i] = 0;
  }
  throw Error('Windows version limit reached');
}

function nextLetters(previous) {
  if (!/^[a-z]*$/.test(previous)) throw Error('Invalid development suffix');
  const digits = previous.split('');
  for (let i = digits.length - 1; i >= 0; i--) {
    if (digits[i] !== 'z') {
      digits[i] = String.fromCharCode(digits[i].charCodeAt(0) + 1);
      return digits.join('');
    }
    digits[i] = 'a';
  }
  return 'a' + digits.join('');
}

function developmentVersion(stable, tags, current = []) {
  if (!validVersion(stable)) throw Error('Invalid base version');
  const prefix = 'v' + stable;
  const suffix = tag => tag.startsWith(prefix) ? tag.slice(prefix.length) : '';
  const already = current.find(tag => /^[a-z]+$/.test(suffix(tag)));
  if (already) return already.slice(1);
  let last = '';
  for (const tag of tags) {
    const part = suffix(tag);
    if (/^[a-z]+$/.test(part) && (part.length > last.length ||
        (part.length === last.length && part > last))) last = part;
  }
  return stable + nextLetters(last);
}

// Local Electron development needs no credentials or network access.
function localVersion(fallback) {
  const git = (...args) => execFileSync('git', args, {
    cwd: __dirname, encoding: 'utf8', windowsHide: true, stdio: ['ignore','pipe','ignore'],
  }).trim().split(/\r?\n/);
  try {
    const here = git('tag','--points-at','HEAD');
    const tags = git('tag','--list','v*');
    const stable = tags.filter(tag => tag.startsWith('v') && validVersion(tag.slice(1)))
      .map(tag => tag.slice(1)).reduce((a,b) => newer(a,b) ? a : b, fallback);
    if (git('branch','--show-current')[0] === 'main') return stable;
    const tagged = here.find(tag => /^v\d+\.\d+\.\d+[a-z]+$/.test(tag));
    return tagged ? tagged.slice(1) : developmentVersion(stable, tags);
  } catch {
    return developmentVersion(fallback, []);
  }
}

module.exports = {nextStable, nextLetters, developmentVersion, localVersion};
