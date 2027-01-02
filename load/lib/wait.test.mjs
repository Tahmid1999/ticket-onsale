import assert from 'node:assert/strict';
import { test } from 'node:test';
import { waitForPass } from './wait.js';

const WAITING = { status: 200, body: { state: 'waiting' } };
const ADMITTED = { status: 200, body: { state: 'admitted', pass: 'from-poll' } };
const never = new Promise(() => {});

const settle = () => new Promise((done) => setImmediate(done));

// A fake clock, so no test waits three real seconds.
function fakeClock(t) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 0 });
  return async (seconds) => {
    await settle();
    for (let i = 0; i < seconds; i++) {
      t.mock.timers.tick(1000);
      await settle();
    }
  };
}

test('asks right after the join and again 3 s after every answer', async (t) => {
  const advance = fakeClock(t);
  const asked = [];
  void waitForPass({
    pushed: never,
    poll: async () => {
      asked.push(Date.now());
      return WAITING;
    },
    deadline: 60_000,
  });
  await advance(7);
  assert.deepEqual(asked, [0, 3000, 6000]);
});

test('takes the pass from the poll when no push came', async (t) => {
  const advance = fakeClock(t);
  const answers = [WAITING, ADMITTED];
  const pass = waitForPass({ pushed: never, poll: async () => answers.shift(), deadline: 60_000 });
  await advance(3);
  assert.equal(await pass, 'from-poll');
});

test('takes a pushed pass at once, between two polls', async (t) => {
  const advance = fakeClock(t);
  let push;
  let gotAt;
  void waitForPass({
    pushed: new Promise((done) => (push = done)),
    poll: async () => WAITING,
    deadline: 60_000,
  }).then((pass) => (gotAt = [pass, Date.now()]));
  await advance(1);
  push('from-push');
  await settle();
  assert.deepEqual(gotAt, ['from-push', 1000]);
});

test('takes a pushed pass while a slow poll is still under way', async () => {
  const pass = await waitForPass({
    pushed: Promise.resolve('from-push'),
    poll: () => never,
    deadline: Date.now() + 60_000,
  });
  assert.equal(pass, 'from-push');
});

test('a failed poll does not stop the next one', async (t) => {
  const advance = fakeClock(t);
  const answers = [{ status: 502, body: {} }, ADMITTED];
  const pass = waitForPass({ pushed: never, poll: async () => answers.shift(), deadline: 60_000 });
  await advance(3);
  assert.equal(await pass, 'from-poll');
});

test('stops when the place is gone', async () => {
  const poll = async () => ({ status: 404, body: {} });
  assert.equal(await waitForPass({ pushed: never, poll, deadline: Date.now() + 60_000 }), null);
});

test('gives up at the deadline', async (t) => {
  const advance = fakeClock(t);
  const pass = waitForPass({ pushed: never, poll: async () => WAITING, deadline: 5000 });
  await advance(5);
  assert.equal(await pass, null);
});
