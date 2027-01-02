'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');
const test = require('node:test');
const { createModeCodec } = require('../electron/mode-codec.cjs');
const { createModeFiles } = require('../electron/mode-files.cjs');
const { signingService, temporaryModeRoot } = require('./mode-fixture.cjs');

const values = { A10: 1, A11: 50, literacy_gain: 0.5 };
const data = { format: 'HEXSHIFT', version: 1, game: 'eu5', values };

test('each PC signs its own exports and reads the other PC’s file without calling the engine', async () => {
  const firstCalls = [], secondCalls = [];
  const first = createModeCodec(signingService(firstCalls));
  const second = createModeCodec(signingService(secondCalls));
  const a = await first.encode(data);
  const b = await first.encode(data);
  assert.deepEqual([...a.subarray(0, 4)], [0x48, 0x58, 0x4d, 1]);
  assert.deepEqual(firstCalls, ['modeSign', 'modeSign']);
  assert.notDeepEqual(a, b);
  assert.ok(!a.includes(Buffer.from(JSON.stringify(data))));
  assert.deepEqual(await second.decode(a), data);
  assert.deepEqual(await second.decode(b), data);
  assert.deepEqual(secondCalls, []);
  const other = await second.encode(data);
  assert.deepEqual(await first.decode(other), data);
  assert.deepEqual(firstCalls, ['modeSign', 'modeSign']);
  assert.deepEqual(secondCalls, ['modeSign']);
});

test('a reader rejects unsupported, truncated and damaged files without invoking the signer', async () => {
  const valid = await createModeCodec(signingService()).encode(data);
  const calls = [];
  const reader = createModeCodec(signingService(calls));
  const version = Buffer.from(valid);
  version[3] = 255;
  for (const input of [null, Buffer.from(JSON.stringify(data)), valid.subarray(0, 12), version,
    Buffer.concat([valid, Buffer.alloc(65536)])])
    await assert.rejects(reader.decode(input));
  // HXM v1 has a 32-byte header and ends in a tag, public key and signature.
  const end = valid.length - 64 - 64;
  for (const index of [32, end - 1, end, valid.length - 1]) {
    const damaged = Buffer.from(valid);
    damaged[index] ^= 1;
    await assert.rejects(reader.decode(damaged));
  }
  assert.deepEqual(await reader.decode(valid), data);
  assert.deepEqual(calls, []);
});

test('an invalid signature from the signing service leaves no file behind', async t => {
  const root = await temporaryModeRoot(t);
  const sign = signingService();
  const codec = createModeCodec(async (...args) => {
    const result = await sign(...args);
    return { ...result, signature: '' };
  });
  const files = createModeFiles(root, codec);
  await assert.rejects(files.save('eu5', '실패', values));
  assert.deepEqual(await fs.readdir(await files.folder('eu5')), []);
});

test('copying a single HXM file to another Documents folder makes it available on startup', async t => {
  const root = await temporaryModeRoot(t);
  const first = createModeFiles(path.join(root, 'first'), createModeCodec(signingService()));
  const secondDir = path.join(root, 'second');
  const calls = [];
  const second = createModeFiles(secondDir, createModeCodec(signingService(calls)));
  const saved = await first.save('eu5', '고려 연구', values);
  const source = path.join(await first.folder('eu5'), '고려 연구.hxm');
  const target = await second.folder('eu5');
  await fs.copyFile(source, path.join(target, '고려 연구.hxm'));
  assert.deepEqual(await fs.readdir(target), ['고려 연구.hxm']);
  const restarted = createModeFiles(secondDir, createModeCodec(signingService(calls)));
  assert.deepEqual(await restarted.list('eu5'), { presets: [saved], invalid: 0 });
  assert.deepEqual(await restarted.open('eu5', saved.name), saved);
  assert.deepEqual(await restarted.list('victoria3'), { presets: [], invalid: 0 });
  const truncated = (await fs.readFile(source)).subarray(0, 15);
  await fs.writeFile(path.join(target, '잘림.hxm'), truncated);
  assert.deepEqual(await restarted.list('eu5'), { presets: [saved], invalid: 1 });
  assert.deepEqual(calls, []);
});
