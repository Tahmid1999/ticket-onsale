const POLL_MS = 3000;

// Resolves with the promise's value, or with undefined after `ms`.
export function within(promise, ms) {
  return new Promise((done) => {
    const timer = setTimeout(done, ms);
    promise.then((value) => {
      clearTimeout(timer);
      done(value);
    });
  });
}

// What both clients do while they wait (QueueView.tsx, queue.dart): ask right after the join
// and 3 s after every answer, pushes or not, and take the pass from whichever brings it first.
export async function waitForPass({ pushed, poll, deadline }) {
  const push = pushed.then((pass) => ({ status: 200, body: { state: 'admitted', pass } }));
  while (Date.now() < deadline) {
    const me = await Promise.race([push, poll()]);
    if (me.body.state === 'admitted') return me.body.pass;
    if (me.status === 404) return null;
    const pass = await within(pushed, Math.min(POLL_MS, deadline - Date.now()));
    if (pass) return pass;
  }
  return null;
}
