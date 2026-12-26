'use strict';
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const {validVersion} = require('../../desktop/electron/updates.cjs');
const {nextStable, developmentVersion} = require('../../desktop/scripts/versions.cjs');

const oid = value => /^[0-9a-f]{40}$/.test(value);
const id = value => /^[1-9]\d*$/.test(String(value));
const git = (...args) => execFileSync('git', args, {encoding:'utf8', windowsHide:true}).trim();
const gh = endpoint => JSON.parse(execFileSync('gh', ['api','repos/' + process.env.GITHUB_REPOSITORY + '/' + endpoint],
  {encoding:'utf8', maxBuffer:16 * 1024 * 1024, windowsHide:true}));

// Do not promote artifacts from PRs, forks, manual jobs or a different source tree.
function reusableRun(run, repo, tree) {
  return run.path === '.github/workflows/release.yml' && run.event === 'push' &&
    run.head_branch === 'develop' && run.status === 'completed' && run.conclusion === 'success' &&
    run.repository?.full_name === repo && run.head_repository?.full_name === repo &&
    id(run.id) && oid(run.head_sha) && run.head_commit?.id === run.head_sha &&
    run.head_commit.tree_id === tree;
}

function findBuild(read, repo, tree, name) {
  for (let page = 1; page <= 10; page++) {
    const result = read('actions/workflows/release.yml/runs?branch=develop&event=push&status=success&per_page=100&page=' + page);
    for (const run of result.workflow_runs) {
      if (!reusableRun(run, repo, tree)) continue;
      const {artifacts} = read('actions/runs/' + run.id + '/artifacts');
      const matches = artifacts.filter(a => a.name === name && !a.expired &&
        Date.parse(a.expires_at) > Date.now() + 15 * 60000 &&
        a.size_in_bytes > 4096 && /^sha256:[0-9a-f]{64}$/.test(a.digest) &&
        a.workflow_run?.id === run.id && a.workflow_run.head_sha === run.head_sha);
      if (matches.length === 1) return {runId:String(run.id), commit:run.head_sha};
    }
    if (result.workflow_runs.length < 100 || page * 100 >= result.total_count) break;
  }
  return null;
}

function plan({event, ref, base, repo, sha, tree, runId, latest, requested, tags, here, read}) {
  if (!oid(sha) || !oid(tree) || !id(runId)) throw Error('Invalid workflow identity');
  const main = event === 'pull_request' ? base === 'main' : ref === 'refs/heads/main';
  const pushMain = event === 'push' && main;
  const dispatch = event === 'workflow_dispatch' && main;
  const develop = event === 'push' && ref === 'refs/heads/develop';
  const stable = latest.tag_name?.slice(1);
  if (latest.tag_name !== 'v' + stable || !validVersion(stable) || latest.draft !== false || latest.prerelease !== false)
    throw Error('Cannot confirm the current stable release');
  const version = nextStable(stable);
  const label = developmentVersion(stable, tags, here);
  if (dispatch && requested && requested !== 'v' + version) throw Error('Expected v' + version);
  const published = main && (latest.target_commitish === sha || here.includes(latest.tag_name));
  const artifact = 'verified-windows-' + tree + '-from-v' + stable;
  let source;
  if (main && !published) {
    try { source = findBuild(read, repo, tree, artifact); }
    catch { console.warn('Cannot confirm a matching build. Full Windows checks required.'); }
  }
  return {
    tree, version, stable, label, artifact, develop,
    source_run:source?.runId || String(runId), source_commit:source?.commit || sha,
    build:!published && !source, reuse:!!source, release:!published && (pushMain || dispatch),
    publish:pushMain || (dispatch && !!requested),
  };
}

function main() {
  const e = process.env;
  const p = plan({
    event:e.GITHUB_EVENT_NAME, ref:e.GITHUB_REF, base:e.GITHUB_BASE_REF, repo:e.GITHUB_REPOSITORY,
    sha:e.GITHUB_SHA, tree:git('rev-parse','HEAD^{tree}'), runId:e.GITHUB_RUN_ID,
    latest:gh('releases/latest'), requested:e.PUBLISH_TAG,
    tags:git('tag','--list','v*').split(/\r?\n/), here:git('tag','--points-at','HEAD').split(/\r?\n/), read:gh,
  });
  for (const [key,value] of Object.entries(p)) fs.appendFileSync(e.GITHUB_OUTPUT, key + '=' + value + '\n');
  const summary = p.reuse ? 'Reusing verified develop run ' + p.source_run :
    p.build ? 'Full Windows verification' : 'Already released';
  console.log(summary, p.tree);
  fs.appendFileSync(e.GITHUB_STEP_SUMMARY, '## ' + summary + '\n\nSource tree ' + p.tree +
    (p.develop ? '\n\nDevelopment build **v' + p.label + '**' : '') +
    (p.release ? '\n\nRelease **v' + p.version + '**' : '') + '\n');
}

if (require.main === module) main();
module.exports = {plan, findBuild, reusableRun};
