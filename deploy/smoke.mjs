// Usage: node deploy/smoke.mjs <webUrl> <apiUrl>
// Needs BOT_KEY in the environment: prod sends humans to Stripe, so the smoke guest
// pays through the stub the way the race bots do.
const [webUrl, apiUrl] = process.argv
  .slice(2)
  .map((u) => u?.replace(/\/$/, ''));
if (!webUrl || !apiUrl) {
  console.error('usage: node deploy/smoke.mjs <webUrl> <apiUrl>');
  process.exit(2);
}
const botKey = process.env.BOT_KEY;
if (!botKey) {
  console.error('BOT_KEY is not set');
  process.exit(2);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;

async function check(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    console.log(`ok    ${name} (${Date.now() - t0} ms)`);
  } catch (e) {
    failed++;
    console.log(`FAIL  ${name}: ${e.message}`);
  }
}

// A Vercel function can take a few seconds on its first hit, so web pages get retries.
async function get(url, tries = 1) {
  let last;
  for (let i = 0; i < tries; i++) {
    try {
      const res = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status === 200) return res;
      last = new Error(`${url} answered ${res.status}`);
    } catch (e) {
      last = e;
    }
    await sleep(3000);
  }
  throw last;
}

// One guest, one cookie jar.
let cookie = '';
async function api(method, path, { headers = {}, body } = {}) {
  const res = await fetch(apiUrl + path, {
    method,
    headers: {
      ...(body && { 'content-type': 'application/json' }),
      ...(cookie && { cookie }),
      ...headers,
    },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  for (const c of res.headers.getSetCookie()) {
    const pair = c.split(';')[0];
    const name = pair.split('=')[0];
    cookie = cookie
      .split('; ')
      .filter((p) => p && !p.startsWith(name + '='))
      .concat(pair)
      .join('; ');
  }
  const text = await res.text();
  const json = text ? JSON.parse(text) : {};
  if (res.status >= 300)
    throw new Error(
      `${method} ${path} answered ${res.status} ${text.slice(0, 120)}`,
    );
  return json;
}

await check('api /health', async () => {
  const h = await api('GET', '/health');
  if (h.postgres !== 'ok' || h.redis !== 'ok')
    throw new Error(JSON.stringify(h));
});

// The stub draws a real show's outcome: it abandons about 5% of payments and can take
// 15 s on the rest. One unlucky draw says nothing about the deploy, so each attempt is a
// fresh guest and the check fails only when all of them do.
async function buyOneSeat() {
  cookie = '';
  const show = await api('GET', '/shows/demo');
  await api('POST', '/fans/me', { headers: { 'x-bot-key': botKey } });
  await api('POST', `/queue/${show.id}/join`);

  let pass;
  for (const t0 = Date.now(); !pass; await sleep(1000)) {
    if (Date.now() - t0 > 60_000) throw new Error('not admitted within 60 s');
    const me = await api('GET', `/queue/${show.id}/me`);
    if (me.state === 'admitted') pass = me.pass;
  }

  const map = await api('GET', `/shows/${show.id}/seats`);
  const free = map.seats.filter((s) => s[2] === 'free');
  if (!free.length) throw new Error('no free seat on the demo show');
  // Back of the house: the demo is sold to its target, and a random free seat could be
  // the one a human is holding.
  const seat = free[free.length - 1][0];
  const hold = await api('POST', `/shows/${show.id}/holds`, {
    headers: { 'x-admission': pass },
    body: { seatIds: [seat] },
  });

  const t0 = Date.now();
  const { clientSecret } = await api('POST', `/holds/${hold.holdId}/pay`);
  const intent = clientSecret.split('_secret_')[0];
  await api('POST', `/stub/intents/${intent}/authorize`, {
    headers: { 'x-bot-key': botKey },
  });

  for (;;) {
    const mine = await api('GET', `/tickets/mine?show=${show.id}`);
    if (mine.length === 1) break;
    if (Date.now() - t0 > 25_000)
      throw new Error('no ticket 25 s after authorizing');
    await sleep(500);
  }
}

await check('guest buys one seat and gets a ticket', async () => {
  const tries = 3;
  for (let attempt = 1; ; attempt++) {
    try {
      await buyOneSeat();
      console.log(`      succeeded on attempt ${attempt} of ${tries}`);
      return;
    } catch (e) {
      if (attempt === tries) throw e;
      console.log(`      attempt ${attempt} of ${tries} failed: ${e.message}`);
    }
  }
});

await check('api /race/current answers', async () => {
  await api('GET', '/race/current');
});

for (const locale of ['en', 'de']) {
  await check(`web /${locale} returns 200`, async () => {
    await get(`${webUrl}/${locale}`, 3);
  });
}

await check(
  'web /en/ops can be framed only by the portfolio hosts',
  async () => {
    const res = await get(`${webUrl}/en/ops`, 3);
    const csp = res.headers.get('content-security-policy') ?? '';
    if (!csp.startsWith('frame-ancestors ') || csp.includes("'none'")) {
      throw new Error(`content-security-policy was "${csp}"`);
    }
  },
);

if (failed) {
  console.log(`${failed} check(s) failed`);
  process.exit(1);
}
console.log('all checks passed');
