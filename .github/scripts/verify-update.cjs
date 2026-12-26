'use strict';
const {getRelease, download} = require('../../desktop/electron/updates.cjs');
const {setTimeout:wait} = require('node:timers/promises');
const {sha256} = require('../../download/verified.json');
const {GITHUB_REPOSITORY:repo, PREVIOUS_VERSION:previous, RELEASE_VERSION:version} = process.env;

// Hosted runners share the anonymous API quota. Retry only these two API reads
// with the workflow token. The redirect to the asset CDN must stay anonymous.
async function readRelease(url, options) {
  const response = await fetch(url, options);
  const api = 'https://api.github.com/repos/' + repo + '/releases/';
  if (![403, 429].includes(response.status) || !process.env.GH_TOKEN ||
      !url.startsWith(api) || !/^(latest|assets\/[0-9]+)$/.test(url.slice(api.length)) ||
      !['error', 'manual'].includes(options.redirect)) return response;
  await response.body?.cancel();
  console.log('Retrying the release API read with the workflow quota.');
  return fetch(url, {...options, headers: {...options.headers, Authorization: 'Bearer ' + process.env.GH_TOKEN}});
}

// Use the same public feed, redirect rules, size and digest checks as an installed client.
async function verify() {
  for (let attempt = 1; attempt <= 5; attempt++) {
    try {
      const signal = AbortSignal.timeout(90000);
      const release = await getRelease(repo, previous, readRelease, signal);
      if (!release?.asset || release.version !== version) throw Error('Waiting for the new public release');
      if (release.asset.hash !== sha256) throw Error('The public installer digest differs from the verified build');
      await download(repo, release.asset, 'public-installer-' + attempt + '.exe', readRelease, signal);
      console.log('Public update ' + previous + ' -> ' + version + ' verified: ' + sha256);
      return;
    } catch (error) {
      if (attempt === 5) throw error;
      console.warn(error.message);
      await wait(12000);
    }
  }
}
verify().catch(error => { console.error(error); process.exitCode = 1; });
