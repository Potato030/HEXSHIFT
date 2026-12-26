'use strict';

// Called only by build-installer.ps1. A real Inno Setup process runs on approval.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const {Readable} = require('node:stream');
const {version: latest} = require('../package.json');

async function main() {
  assert.ok(process.platform === 'win32' && process.env.GITHUB_ACTIONS === 'true' &&
    process.env.RUNNER_ENVIRONMENT === 'github-hosted', 'Only run on disposable GitHub-hosted Windows runners');
  assert.equal(process.argv.length, 4, 'Expected install root and HEXSHIFT-Setup.exe');
  const root = fs.realpathSync(process.argv[2]);
  const setup = fs.realpathSync(process.argv[3]);
  assert.equal(path.relative(fs.realpathSync(process.env.RUNNER_TEMP), path.dirname(root)), '');
  assert.match(path.basename(root), /^HEXSHIFT test [0-9a-f-]{36}$/i);
  assert.equal(setup, fs.realpathSync(path.join(__dirname, '../release/HEXSHIFT-Setup.exe')));

  const marker = path.join(root, 'current.version');
  const before = fs.readFileSync(marker, 'utf8');
  assert.equal(before.trim(), 'electron-2.0.14');
  const directory = path.join(root, before.trim());
  const app = path.join(directory, 'resources', 'app');
  const {version: installed, updateRepository: repo} = require(path.join(app, 'package.json'));
  assert.equal(installed, '2.0.14');
  const {rcedit} = await import('rcedit');
  await rcedit(path.join(directory, 'HEXSHIFT.exe'), {'file-version':installed, 'product-version':installed});
  const {createUpdater} = require(path.join(app, 'electron', 'updates.cjs'));
  // Give the restarted desktop process its own profile, separate from the preservation fixture.
  process.env.LOCALAPPDATA = path.join(root, 'isolated-update-profile');
  fs.mkdirSync(process.env.LOCALAPPDATA);

  const sha = crypto.createHash('sha256');
  let size = 0;
  for await (const chunk of fs.createReadStream(setup)) {
    size += chunk.length;
    sha.update(chunk);
  }
  const asset = {id: 123, name: 'HEXSHIFT-Setup.exe', state: 'uploaded',
    size, digest: 'sha256:' + sha.digest('hex')};
  const api = 'https://api.github.com/repos/' + repo + '/releases/';
  const requests = [], errors = [];
  let exits = 0;
  const updater = createUpdater({
    directory, repo, installed, enabled: true,
    log: message => errors.push(message),
    onLaunched() { exits++; },
    async get(url) {
      requests.push(url);
      if (url === api + 'latest') {
        return Response.json({tag_name: 'v' + latest, draft: false, prerelease: false, assets: [asset]});
      }
      assert.equal(url, api + 'assets/' + asset.id);
      return new Response(Readable.toWeb(fs.createReadStream(setup)));
    }
  });

  const offer = await updater.check();
  assert.equal(offer.status, 'available', errors.join('\n') || offer.description);
  assert.deepEqual(requests, [api + 'latest']);
  const state = await updater.respond(offer.offerId, true);
  assert.equal(state.status, 'installing', errors.join('\n') || state.description);
  assert.equal(state.current, installed);
  assert.equal(state.latest, latest);
  assert.equal(exits, 1);
  assert.deepEqual(requests, [api + 'latest', api + 'assets/' + asset.id]);
  assert.equal(fs.readFileSync(marker, 'utf8'), before);
  assert.ok(!fs.existsSync(path.join(root, 'bin')));
  updater.close();
  // Exit naturally to release /WAITPID. PowerShell verifies the completed installation.
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
