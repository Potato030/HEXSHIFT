'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const test = require('node:test');
const { createModeFiles } = require('../electron/mode-files.cjs');

const values = { A10: 1, A11: 75, literacy_gain: 0.5 };
const preset = { format: 'HEXSHIFT', version: 1, game: 'eu5', values };
const encode = (delta = {}) => JSON.stringify({ ...preset, ...delta });
// The storage layer sees opaque bytes. Keep these tests independent of the app codec.
const codec = {
  async encode(data) { return Buffer.from(JSON.stringify(data)); },
  async decode(bytes) {
    try {
      return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    } catch { throw Error('HEXSHIFT'); }
  },
};

async function setup(t) {
  const parent = await fs.realpath(os.tmpdir());
  const root = await fs.mkdtemp(path.join(parent, 'hexshift-modes-'));
  t.after(async () => {
    assert.equal(path.dirname(await fs.realpath(root)), parent);
    assert.match(path.basename(root), /^hexshift-modes-/);
    await fs.rm(root, { force: true, recursive: true });
  });
  const documents = path.join(root, '문서');
  const folder = path.join(documents, 'HEXSHIFT');
  const files = createModeFiles(documents, codec);
  const external = async (name, contents = encode()) => {
    const file = path.join(root, name);
    await fs.writeFile(file, contents);
    return file;
  };
  return { documents, folder, files, root, external };
}

test('portable files contain only versioned numeric values and survive a new app session', async t => {
  const { documents, folder, files } = await setup(t);
  assert.equal(await files.folder(), folder);
  const first = await files.save('eu5', '고려 내정', values);
  assert.deepEqual(first, { game: 'eu5', name: '고려 내정', values });
  const target = path.join(folder, '고려 내정.hxm');
  assert.deepEqual(JSON.parse(await fs.readFile(target, 'utf8')), preset);
  await fs.utimes(target, 100, 100);
  const last = await files.save('eu5', '전시 2', { A11: 100 });
  await files.save('victoria3', '산업화', { V3_health: 1 });
  const next = createModeFiles(documents, codec);
  assert.deepEqual(await next.list('eu5'), { presets: [last, first], invalid: 0 });
  assert.deepEqual(await next.open('eu5', '고려 내정'), first);
  await assert.rejects(next.open('eu4', '고려 내정'), /다른 게임/);
  await assert.rejects(next.open('eu5', '..\\escape'), /이름/);
  assert.deepEqual(await next.list('slotbound'), { presets: [], invalid: 0 });
  assert.deepEqual(await next.importFile('eu5', target), first);
  await fs.unlink(target);
  assert.deepEqual(await next.list('eu5'), { presets: [last], invalid: 0 });
});

test('import checks the game, copies into Documents and does not replace a conflicting name', async t => {
  const { files, external, folder } = await setup(t);
  const source = await external('친구.HXM', '\ufeff' + encode());
  await assert.rejects(files.importFile('eu4', source), /다른 게임/);
  assert.deepEqual((await files.list('eu4')).presets, []);
  const named = await files.importFile('eu5', source);
  assert.deepEqual(named, { name: '친구', game: 'eu5', values });
  assert.deepEqual(await files.importFile('eu5', source), named);
  assert.equal(await fs.readFile(source, 'utf8'), '\ufeff' + encode());
  assert.equal(await fs.readFile(path.join(folder, '친구.hxm'), 'utf8'), '\ufeff' + encode());
  await fs.writeFile(source, encode());
  await assert.rejects(files.importFile('eu5', source), /같은 이름/);
  await fs.writeFile(source, encode({ values: { A11: 10 } }));
  await assert.rejects(files.importFile('eu5', source), /같은 이름/);
  await assert.rejects(files.save('eu5', '친구', values), /같은 이름/);
  await assert.rejects(files.save('victoria3', '친구', { V3_health: 1 }), /같은 이름/);
  assert.deepEqual(await fs.readdir(folder), ['친구.hxm']);
  assert.deepEqual(await files.list('eu5'), { presets: [named], invalid: 0 });
});

test('a manually placed file is visible on the next scan, even next to broken or foreign entries', async t => {
  const { files, folder } = await setup(t);
  assert.deepEqual(await files.list('eu5'), { presets: [], invalid: 0 });
  const put = (name, contents) => fs.writeFile(path.join(folder, name), contents);
  await put('직접 복사.HXM', encode());
  await put('읽지 않음.txt', 'not json');
  await put('무관.hxm.tmp', encode());
  const invalid = [
    'null', '[]', '{', Buffer.from([0xc3, 0x28]), encode({ game: 'constructor' }),
    encode({ game: 'eu5/..' }), encode({ format: 'Other' }), encode({ version: 2 }),
    encode({ path: 'C:\\anything' }), encode({ values: { A10: '1' } }), encode({ values: [] }),
    encode({ values: {} }), encode({ values: { A11: null } }), encode({ values: { command: {} } }),
    encode({ game: null }), encode().replace('"A10":1', '"A10":1e999'),
    encode().replace('"A10":1', '"__proto__":1'), encode() + ' '.repeat(64 * 1024),
  ];
  for (const [i, data] of invalid.entries()) await put('broken-' + i + '.hxm', data);
  for (const file of ['읽지 않음.txt', 'broken-0.hxm', 'broken-17.hxm'])
    await assert.rejects(files.importFile('eu5', path.join(folder, file)), /HEXSHIFT/);
  assert.deepEqual(await files.list('eu5'), {
    presets: [{ name: '직접 복사', game: 'eu5', values }],
    invalid: invalid.length,
  });
});

test('unsafe names, invalid types, identifiers and excessive counts fail before any output', async t => {
  const { files, root } = await setup(t);
  for (const name of ['', ' ', ' a', 'a ', 'a.', '.hidden', 'a/../b', '..\\x', 'C:\\tmp', 'a:b',
    'x.hxm', 'a\0b', 'a\u202eb', 'a\ud800', '한'.repeat(101), 'NUL', 'aux.txt', 'LPT²', 'COM1', 'PRN', 1])
    await assert.rejects(files.save('eu5', name, values), /이름/);
  for (const data of [null, {}, true, [1], { A10: true }, { A10: NaN }, { A10: Infinity }, { A10: -Infinity },
    { 'a/b': 1 }, { ['x'.repeat(81)]: 1 }, { constructor: 1 }, { prototype: 1 }, { 한글: 1 },
    Object.fromEntries(Array.from({ length: 257 }, (_, i) => ['a' + i, i]))])
    await assert.rejects(files.save('eu5', '파일', data));
  for (const game of ['constructor', '../eu5', 'EU5', 'a'.repeat(50), null]) {
    await assert.rejects(files.save(game, 'A', values));
    await assert.rejects(files.list(game));
  }
  await assert.rejects(files.importFile('eu5', 'relative.hxm'));
  await assert.rejects(files.importFile('eu5', root + path.sep + '..' + path.sep + 'test.hxm'));
  assert.throws(() => createModeFiles('relative', codec));
  assert.throws(() => createModeFiles(root));
  assert.deepEqual(await fs.readdir(root), []);
});

test('a junction cannot redirect the folder or an external import', async t => {
  const { files, root, documents, folder, external } = await setup(t);
  await fs.mkdir(documents);
  const other = path.join(root, 'other');
  await fs.mkdir(other);
  await fs.symlink(other, folder, 'junction');
  await assert.rejects(files.folder(), /폴더/);
  await assert.rejects(files.save('eu5', '내보내기', values));
  await assert.rejects(files.list('eu5'));
  assert.deepEqual(await fs.readdir(other), []);
  await external('other/test.hxm');
  const link = path.join(root, 'link');
  await fs.symlink(other, link, 'junction');
  await assert.rejects(files.importFile('eu5', path.join(link, 'test.hxm')), /HEXSHIFT/);
});

test('concurrent saves publish one complete file and never leave partial files on failure', async t => {
  const { files, folder } = await setup(t);
  const attempts = await Promise.allSettled([1, 2, 3, 4].map(A11 => files.save('eu5', '동시', { A11 })));
  const saved = attempts.filter(item => item.status === 'fulfilled');
  assert.equal(saved.length, 1);
  assert.deepEqual(await files.list('eu5'), { presets: [saved[0].value], invalid: 0 });
  t.mock.method(fs, 'link', async () => { throw Object.assign(Error('disk full'), { code: 'ENOSPC' }); });
  await assert.rejects(files.save('eu5', '실패', values), /저장/);
  assert.deepEqual(await fs.readdir(folder), ['동시.hxm']);
});

test('volumes without hard links still protect the existing file', async t => {
  const { files } = await setup(t);
  t.mock.method(fs, 'link', async () => { throw Object.assign(Error('unsupported'), { code: 'ENOTSUP' }); });
  const expected = await files.save('eu5', '수동', values);
  await assert.rejects(files.save('eu5', '수동', { A11: 50 }), /같은 이름/);
  assert.deepEqual((await files.list('eu5')).presets, [expected]);
});

test('empty or oversized files never reach the codec, and invalid codec output is not published', async t => {
  const { documents, folder, external } = await setup(t);
  const decode = t.mock.fn(codec.decode);
  const files = createModeFiles(documents, { decode, encode: async () => Buffer.alloc(65537) });
  const large = await external('많음.hxm', Buffer.alloc(65537));
  const empty = await external('비었음.hxm', Buffer.alloc(0));
  await assert.rejects(files.importFile('eu5', large), /HEXSHIFT/);
  await assert.rejects(files.importFile('eu5', empty), /HEXSHIFT/);
  assert.equal(decode.mock.callCount(), 0);
  await assert.rejects(files.save('eu5', '용량 초과', values), /HEXSHIFT/);
  assert.deepEqual(await files.list('eu5'), { presets: [], invalid: 0 });
  assert.deepEqual(await fs.readdir(folder), []);
});

test('verify runs once before import and can refuse incompatible content without writing', async t => {
  const { files, external, folder } = await setup(t);
  const source = await external('검토.hxm');
  const refuse = t.mock.fn(data => {
    assert.deepEqual(data, { game: 'eu5', name: '검토', values });
    throw Error('호환 불가');
  });
  await assert.rejects(files.importFile('eu5', source, refuse), /호환 불가/);
  assert.equal(refuse.mock.callCount(), 1);
  assert.deepEqual(await files.list('eu5'), { presets: [], invalid: 0 });
  const allow = t.mock.fn(async () => assert.deepEqual(await fs.readdir(folder), []));
  await files.importFile('eu5', source, allow);
  assert.equal(allow.mock.callCount(), 1);
});

test('imports preserve the original bytes and both codec operations need only the file data', async t => {
  const { documents, external, folder } = await setup(t);
  const opaque = Buffer.from([0, 1, 2, 3, 0xff]);
  const files = createModeFiles(documents, {
    async encode(data) {
      assert.deepEqual(data, preset);
      assert.equal(arguments.length, 1);
      return opaque;
    },
    async decode(bytes) {
      assert.equal(arguments.length, 1);
      assert.deepEqual(bytes, opaque);
      return preset;
    },
  });
  const source = await external('공유.hxm', opaque);
  const verify = t.mock.fn();
  const success = await files.importFile('eu5', source, verify);
  assert.deepEqual(success, { name: '공유', game: 'eu5', values });
  assert.equal(verify.mock.callCount(), 1);
  assert.deepEqual(await files.list('eu5'), { presets: [success], invalid: 0 });
  assert.deepEqual(await files.open('eu5', '공유'), success);
  await files.save('eu5', '저장', values);
  for (const name of ['공유.hxm', '저장.hxm'])
    assert.deepEqual(await fs.readFile(path.join(folder, name)), opaque);
});

test('discovery stops at 512 candidates without treating extra files as corrupt', async t => {
  const { files } = await setup(t);
  const dir = await files.folder();
  await fs.writeFile(path.join(dir, 'bad.hxm'), '');
  let visited = 0;
  t.mock.method(fs, 'opendir', async () => (async function* () {
    yield { name: 'ignored.hxm.tmp' };
    while (visited < 520) {
      visited++;
      yield { name: 'bad.hxm' };
    }
  })());
  assert.deepEqual(await files.list('eu5'), { presets: [], invalid: 512 });
  assert.equal(visited, 513);
});
