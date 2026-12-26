'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const {validVersion} = require('../../desktop/electron/updates.cjs');

function stamp(dir, version) {
  if (!validVersion(version)) throw Error('Invalid installer version');
  // Only the runner's disposable packaging copy gets the next numeric version.
  for (const name of ['package.json','package-lock.json']) {
    const file = path.join(dir, name);
    const data = JSON.parse(fs.readFileSync(file,'utf8'));
    data.version = version;
    if (name === 'package-lock.json') data.packages[''].version = version;
    fs.writeFileSync(file, JSON.stringify(data,null,2) + '\n');
  }
}

function fingerprint(dir, env) {
  const exe = path.join(dir,'HEXSHIFT-Setup.exe');
  if (!fs.lstatSync(exe).isFile()) throw Error('Expected a regular installer');
  return {repository:env.GITHUB_REPOSITORY, commit:env.SOURCE_COMMIT, tree:env.SOURCE_TREE,
    run:env.SOURCE_RUN, version:env.RELEASE_VERSION,
    sha256:crypto.createHash('sha256').update(fs.readFileSync(exe)).digest('hex')};
}

function attest(dir, env) {
  if (env.GITHUB_SHA !== env.SOURCE_COMMIT || env.GITHUB_RUN_ID !== env.SOURCE_RUN ||
      require('../../desktop/package.json').version !== env.RELEASE_VERSION)
    throw Error('Unexpected installer build identity');
  fs.writeFileSync(path.join(dir,'verified.json'), JSON.stringify(fingerprint(dir,env)), {flag:'wx'});
}

function verify(dir, env) {
  const meta = JSON.parse(fs.readFileSync(path.join(dir,'verified.json'),'utf8'));
  require('node:assert/strict').deepEqual(meta, fingerprint(dir,env));
  console.log('Verified Windows installer v' + meta.version + ' from run ' + meta.run + ' · ' + meta.sha256);
}

if (require.main === module) {
  const env = process.env;
  if (env.GITHUB_ACTIONS !== 'true') throw Error('Requires a disposable workflow checkout');
  switch (process.argv[2]) {
    case 'stamp': stamp('desktop',env.RELEASE_VERSION); break;
    case 'attest': attest('desktop/release',env); break;
    case 'verify': verify('download',env); break;
    default: throw Error('Unknown installer step');
  }
}
module.exports = {stamp, fingerprint, verify};
