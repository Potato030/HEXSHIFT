'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {developmentVersion,nextStable} = require('../scripts/versions.cjs');
const {plan} = require('../../.github/scripts/release-plan.cjs');
const {stamp,fingerprint,verify} = require('../../.github/scripts/installer.cjs');
const {appIdentity,migrateSettings} = require('../electron/app-identity.cjs');
const {selectRelease,createUpdater} = require('../electron/updates.cjs');

const repo = 'example/HEXSHIFT', tree = 'a'.repeat(40), source = 'b'.repeat(40), sha = 'c'.repeat(40);
const base = {
  repo, tree, sha, event:'push', ref:'refs/heads/main', runId:401,
  latest:{tag_name:'v2.0.19', draft:false, prerelease:false, target_commitish:'e'.repeat(40)},
  tags:['v2.0.19'], here:[],
};
function decide(options = {}, runChanges = {}, assetChanges = {}) {
  const run = {id:298, path:'.github/workflows/release.yml', head_sha:source,
    head_commit:{id:source,tree_id:tree}, head_branch:'develop', event:'push',
    status:'completed', conclusion:'success', repository:{full_name:repo},
    head_repository:{full_name:repo}, ...runChanges};
  const asset = {name:'verified-windows-' + tree + '-from-v2.0.19', expired:false,
    expires_at:'2099-12-31T23:59:59Z', workflow_run:{id:298, head_sha:source},
    size_in_bytes:123456, digest:'sha256:' + 'f'.repeat(64), ...assetChanges};
  const read = api => {
    if (api.startsWith('actions/workflows/release.yml/runs?branch=develop&event=push&status=success&'))
      return {workflow_runs:[run],total_count:1};
    if (api === 'actions/runs/298/artifacts') return {artifacts:[asset]};
    throw Error('Unexpected API endpoint ' + api);
  };
  return plan({...base, read, ...options});
}

test('development labels roll over without advancing the numeric release', () => {
  assert.equal(developmentVersion('2.0.19', ['v2.0.18z','v2.0.190b']), '2.0.19a');
  assert.equal(developmentVersion('2.0.19', ['v2.0.19a']), '2.0.19b');
  assert.equal(developmentVersion('2.0.19', ['v2.0.19z','v2.0.19b']), '2.0.19aa');
  assert.equal(developmentVersion('2.0.19', ['v2.0.19z','v2.0.19az']), '2.0.19ba');
  assert.equal(developmentVersion('2.0.19', ['v2.0.19b'], ['v2.0.19a']), '2.0.19a');
  assert.equal(developmentVersion('2.0.20', ['v2.0.19aa']), '2.0.20a');
  assert.equal(nextStable('2.0.19'), '2.0.20');
  assert.equal(nextStable('2.0.65535'), '2.1.0');
  assert.throws(() => nextStable('2.0.19b'));
});

test('develop pushes build once, tag only a development version and never publish', () => {
  const p = decide({ref:'refs/heads/develop',tags:['v2.0.19a']});
  assert.equal(p.label, '2.0.19b');
  assert.ok(p.develop && p.build && !p.publish && !p.release && !p.reuse);
  const pr = decide({event:'pull_request',base:'develop',ref:'refs/pull/1/merge'});
  assert.ok(!pr.develop && pr.build && !pr.release && !pr.publish);
});

test('a trusted identical develop build skips both main Windows jobs, only push publishes', () => {
  const pr = decide({event:'pull_request',base:'main',ref:'refs/pull/2/merge'});
  const push = decide();
  for (const p of [pr,push]) {
    assert.ok(!p.build && p.reuse && !p.develop);
    assert.equal(p.source_run, '298');
    assert.equal(p.source_commit, source);
    assert.equal(p.version,'2.0.20');
  }
  assert.ok(!pr.release && !pr.publish && push.release && push.publish);
});

test('changed source, fork, failed or untrusted workflow cannot qualify for reuse', () => {
  for (const change of [{head_commit:{id:source, tree_id:sha}}, {head_repository:{full_name:'evil/repo'}},
    {event:'pull_request'}, {head_branch:'main'}, {path:'.github/workflows/other.yml'},
    {conclusion:'failure'}, {status:'in_progress'}, {head_sha:sha}]) {
    const p = decide({}, change);
    assert.ok(p.build && !p.reuse && p.source_run === '401' && p.source_commit === sha);
  }
});

test('artifact validity, source run and version base are all required', () => {
  for (const change of [{expired:true}, {expires_at:'2020-01-01'}, {digest:null}, {size_in_bytes:0},
    {name:'other'}, {workflow_run:{id:299,head_sha:source}}, {workflow_run:{id:298,head_sha:sha}}]) {
    const p = decide({}, {}, change);
    assert.ok(p.build && !p.reuse);
  }
  const changed = decide({latest:{...base.latest,tag_name:'v2.0.20'}});
  assert.ok(changed.build && changed.version === '2.0.21' && changed.label === '2.0.20a');
});

test('safe retries, branch limits and explicit manual draft behavior', () => {
  const repeat = decide({latest:{...base.latest,target_commitish:sha}});
  assert.ok(!repeat.build && !repeat.release);
  const manual = {event:'workflow_dispatch'};
  assert.ok(decide(manual).release && !decide(manual).publish);
  assert.ok(decide({...manual,requested:'v2.0.20'}).publish);
  assert.throws(() => decide({...manual,requested:'v2.0.21'}));
  assert.ok(!decide({...manual,ref:'refs/heads/develop'}).release);
  assert.throws(() => decide({latest:{...base.latest,tag_name:'v2.0.19b'}}));
});

function temp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'hexshift-release-flow-'));
  t.after(() => fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('stamp touches only the package and lockfile root, integrity rejects modified bytes', t => {
  const dir = temp(t);
  const json = name => JSON.parse(fs.readFileSync(path.join(dir,name),'utf8'));
  fs.writeFileSync(path.join(dir,'package.json'),JSON.stringify({version:'2.0.19'}));
  fs.writeFileSync(path.join(dir,'package-lock.json'),JSON.stringify({
    version:'2.0.19',packages:{'':{version:'2.0.19'}, other:{version:'1.0.0'}}}));
  stamp(dir,'2.0.20');
  assert.equal(json('package.json').version, '2.0.20');
  assert.equal(json('package-lock.json').version, '2.0.20');
  assert.equal(json('package-lock.json').packages[''].version, '2.0.20');
  assert.equal(json('package-lock.json').packages.other.version, '1.0.0');
  assert.throws(() => stamp(dir,'2.0.19a'));
  const env = {GITHUB_REPOSITORY:repo,SOURCE_COMMIT:source,SOURCE_TREE:tree,SOURCE_RUN:'298',RELEASE_VERSION:'2.0.20'};
  const file = path.join(dir,'HEXSHIFT-Setup.exe');
  fs.writeFileSync(file,'fixture');
  fs.writeFileSync(path.join(dir,'verified.json'),JSON.stringify(fingerprint(dir,env)));
  verify(dir,env);
  for (const key of Object.keys(env)) assert.throws(() => verify(dir,{...env,[key]:'incorrect'}));
  fs.appendFileSync(file,'changed');
  assert.throws(() => verify(dir,env));
});

test('portable TEST stays out of the release feed and never imports another profile', async t => {
  const dir = temp(t);
  const profile = appIdentity(dir,true), stable = appIdentity(dir);
  assert.equal(profile.name,'HEXSHIFT TEST');
  assert.notEqual(profile.dataRoot,stable.dataRoot);
  fs.mkdirSync(path.join(dir,'YhCheat/data'),{recursive:true});
  fs.writeFileSync(path.join(dir,'YhCheat/data/settings.json'),'{}');
  migrateSettings(profile);
  assert.ok(!fs.existsSync(profile.dataRoot));
  const updater = createUpdater({directory:dir,installed:'2.0.19b',repo,enabled:false});
  assert.equal((await updater.check()).current,'2.0.19b');
  assert.equal(updater.status().status,'disabled');
  assert.throws(() => selectRelease({draft:false,prerelease:false,tag_name:'v2.0.19b'},'2.0.19'));
});
