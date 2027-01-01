const test = require('node:test');
const assert = require('node:assert/strict');
const { createLibraryPlay, libraryRunning } = require('../electron/library-play.cjs');

test('only the selected library game is queried using fixed Windows tools', async () => {
  const calls = [];
  const execute = async (binary, args, options) => {
    calls.push(args);
    assert.equal(options.windowsHide, true);
    if (binary.endsWith('reg.exe')) return { stdout: 'Running    REG_DWORD    0x1' };
    assert.ok(binary.endsWith('tasklist.exe'));
    return { stdout: '"Jigsaw.exe","145","Console"' };
  };
  assert.ok(await libraryRunning('steam_294100', execute));
  assert.ok(calls[0][1].endsWith('\\Apps\\294100'));
  assert.ok(await libraryRunning('ms_jigsaw', execute));
  assert.equal(await libraryRunning('bsg_eft', execute), false);
  for (const id of ['steam_00', 'steam_12/other', 'other.exe', 'eu4'])
    await assert.rejects(libraryRunning(id, execute));
  assert.equal(calls.length, 3);
  await assert.rejects(libraryRunning('steam_294100', async () => { throw Error('timeout'); }));
  assert.equal(await libraryRunning('steam_294100',async () => ({stdout:'Running REG_DWORD 0x0'})),false);
});

test('running, concurrently starting and newly launched library games only open once', async () => {
  for (const id of ['steam_294100', 'ms_jigsaw', 'bsg_eft']) {
    let now = 100, running = false, count = 0;
    const played = [];
    const play = createLibraryPlay({
      now: () => now, locked: () => false, running: async () => running,
      onPlayed: game => played.push(game),
      prepare: async () => async () => { count++; }
    });
    await Promise.all([play.start(id), play.start(id)]);
    assert.equal(await play.start(id), 'opening');
    assert.equal(count, 1);
    running = true;
    assert.equal(await play.status(id), 'running');
    assert.deepEqual(played, [id]); // status polling and duplicates are not plays
    assert.equal(await play.start(id), 'running');
    assert.deepEqual(played, [id, id]);
    assert.equal(count, 1);
    running = false;
    assert.equal(await play.status(id), 'idle');
    assert.equal(await play.start(id), 'opening');
    assert.equal(count, 2);
    assert.deepEqual(played, [id, id, id]);
    now += 30001;
    assert.equal(await play.status(id), 'idle');
  }
});

test('a launch-only game starting during path lookup skips the launch, and errors release the lock', async () => {
  let running = false;
  const played = [];
  const play = createLibraryPlay({
    locked: () => false, running: async () => running,
    onPlayed: id => played.push(id),
    prepare: async () => { running = true; return assert.fail; }
  });
  assert.equal(await play.start('ms_jigsaw'), 'running');
  const failed = createLibraryPlay({
    locked: () => false, running: async () => false,
    onPlayed: id => played.push(id),
    prepare: async () => async () => { throw Error('launch failed'); }
  });
  await assert.rejects(failed.start('bsg_eft'), /launch failed/);
  assert.equal(await failed.status('bsg_eft'), 'idle');
  assert.deepEqual(played, ['ms_jigsaw']);
});
