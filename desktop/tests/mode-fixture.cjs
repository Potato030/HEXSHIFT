'use strict';

const assert = require('node:assert/strict');
const { generateKeyPairSync, sign } = require('node:crypto');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

// Each simulated PC signs with a temporary key pair held only in memory.
function signingService(calls = []) {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const { x, y } = publicKey.export({ format: 'jwk' });
  const raw = Buffer.concat([Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')]);
  assert.equal(raw.length, 64);
  return async (method, params) => {
    calls.push(method);
    assert.equal(method, 'modeSign');
    assert.deepEqual(Object.keys(params), ['payload']);
    const bytes = Buffer.from(params.payload, 'base64');
    assert.ok(bytes.length > 0);
    assert.equal(bytes.toString('base64'), params.payload);
    const signature = sign('sha256', bytes, { key: privateKey, dsaEncoding: 'ieee-p1363' });
    assert.equal(signature.length, 64);
    return { publicKey: raw.toString('base64'), signature: signature.toString('base64') };
  };
}

async function temporaryModeRoot(t) {
  const parent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(parent, 'hexshift-codec-'));
  t.after(async () => {
    assert.equal(path.dirname(await fs.realpath(root)), parent);
    assert.match(path.basename(root), /^hexshift-codec-/);
    await fs.rm(root, { recursive: true, force: true });
  });
  return root;
}

module.exports = { signingService, temporaryModeRoot };
