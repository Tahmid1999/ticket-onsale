// BOT_KEY=... k6 run -e API_URL=... -e SHOW_ID=... load/onsale.js   (see README.md)
import exec from 'k6/execution';
import http from 'k6/http';
import { Counter, Trend } from 'k6/metrics';
import { WebSocket } from 'k6/websockets';
import { takeSeats } from './lib/pick.js';
import {
  connectFrame,
  disconnectFrame,
  eventFrame,
  parseFrame,
  PONG,
  socketUrl,
} from './lib/socketio.js';
import { waitForPass, within } from './lib/wait.js';

const API_URL = (__ENV.API_URL || '').replace(/\/+$/, '');
const SHOW_ID = __ENV.SHOW_ID;
const BOT_KEY = __ENV.BOT_KEY;
const FANS = Number(__ENV.FANS || 50);
const RAMP = Number(__ENV.RAMP || 60);
const ABANDON = Number(__ENV.ABANDON || 0.1);
// Long enough for the last fan to get through a queue that admits 50 a second.
const WATCH = Number(__ENV.WATCH || Math.max(120, Math.ceil(FANS / 50) + 60));
const NSP = '/live';
const STEPS = [
  'guest',
  'page',
  'socket',
  'join',
  'queue',
  'map',
  'hold',
  'pay',
  'authorize',
  'confirm',
];

const queueWait = new Trend('queue_wait', true);
const holdMs = new Trend('hold_ms', true);
const payMs = new Trend('pay_ms', true);
const diffLag = new Trend('diff_lag', true);
const pushGap = new Trend('push_gap', true);
const soldOutAt = new Trend('sold_out_at', true);
const holdConflicts = new Counter('hold_conflicts');
const bought = new Counter('bought');
const abandoned = new Counter('abandoned');
const declined = new Counter('declined');
const gaveUp = new Counter('gave_up');
const notAdmitted = new Counter('not_admitted');
const errors = new Counter('errors');

// A taken seat (409) and "no hold any more" (404) are answers, not failed requests.
http.setResponseCallback(http.expectedStatuses({ min: 200, max: 399 }, 404, 409));

export const options = {
  scenarios: {
    onsale: {
      executor: 'constant-arrival-rate',
      rate: FANS,
      timeUnit: `${RAMP}s`,
      duration: `${RAMP}s`,
      preAllocatedVUs: FANS,
      maxVUs: FANS,
      gracefulStop: `${WATCH + 120}s`,
    },
  },
  summaryTrendStats: ['avg', 'med', 'p(95)', 'p(99)', 'min', 'max'],
  thresholds: {
    errors: [`count<=${Math.floor(FANS * 0.01)}`],
    // Listed so the summary breaks errors down by step.
    ...Object.fromEntries(STEPS.map((s) => [`errors{step:${s}}`, ['count>=0']])),
  },
};

export function setup() {
  if (!API_URL || !SHOW_ID || !BOT_KEY) throw new Error('API_URL, SHOW_ID and BOT_KEY are needed');
  const res = http.get(`${API_URL}/shows/${SHOW_ID}`);
  if (res.status !== 200) throw new Error(`show ${SHOW_ID} answered ${res.status}`);
}

const fail = (step, res) => errors.add(1, { step, status: String(res ? res.status : 0) });
const pause = (ms) => new Promise((done) => setTimeout(done, ms));

// One guest's cookies. k6's own jar would not send the Secure cookie over local HTTP, so
// each request gets an empty jar and the header is written here.
function client() {
  const cookies = {};
  const cookie = () => Object.entries(cookies).map(([k, v]) => `${k}=${v}`).join('; ');
  async function call(method, path, step, body, headers) {
    const res = await http.asyncRequest(method, API_URL + path, body ? JSON.stringify(body) : null, {
      headers: {
        ...(body && { 'content-type': 'application/json' }),
        ...(cookie() && { cookie: cookie() }),
        ...headers,
      },
      jar: new http.CookieJar(),
      tags: { name: `${method} ${step}`, step },
    });
    for (const [name, set] of Object.entries(res.cookies)) cookies[name] = set[0].value;
    let json = {};
    try {
      json = res.json() || {};
    } catch (e) {
      // An error page from the proxy is not JSON; the status says enough.
    }
    return { status: res.status, body: json, ms: res.timings.duration };
  }
  return { call, cookie };
}

// What the page asks for before it joins the queue (ShowFlow.tsx). 404 is "no hold yet".
async function openPage(api) {
  const answers = await Promise.all(
    [`/shows/${SHOW_ID}`, `/tickets/mine?show=${SHOW_ID}`, `/holds/mine?show=${SHOW_ID}`].map(
      (path) => api.call('GET', path, 'page'),
    ),
  );
  const bad = answers.find((res) => res.status !== 200 && res.status !== 404);
  if (bad) fail('page', bad);
  return !bad;
}

function watchShow(cookie) {
  let ready;
  let admit;
  let over = false;
  let pushedAt = 0;
  const joined = new Promise((done) => (ready = done));
  const admitted = new Promise((done) => (admit = done));
  // One error per socket, whether it was refused, never got into the room or was dropped.
  const lost = () => {
    if (!over) fail('socket');
    over = true;
  };
  const ws = new WebSocket(socketUrl(API_URL), null, {
    headers: { Cookie: cookie },
    tags: { name: 'socket' },
  });
  ws.onmessage = ({ data }) => {
    const f = parseFrame(data);
    if (f.type === 'ping') ws.send(PONG);
    else if (f.type === 'open') ws.send(connectFrame(NSP));
    else if (f.type === 'connect') ws.send(eventFrame(NSP, 'watch', { showId: SHOW_ID }, 0));
    else if (f.type === 'ack') ready(true);
    else if (f.type === 'error') lost();
    else if (f.type === 'event' && f.name === 'admitted') admit(f.data.pass);
    else if (f.type === 'event' && f.name === 'queue') {
      if (pushedAt) pushGap.add(Date.now() - pushedAt);
      pushedAt = Date.now();
    } else if (f.type === 'event' && f.name === 'seats' && f.data.at !== undefined) {
      diffLag.add(Date.now() - new Date(f.data.at).getTime());
    }
  };
  ws.onclose = lost;
  ws.onerror = () => {};
  within(joined, 15_000).then((ok) => ok || lost());
  const close = () => {
    over = true;
    if (ws.readyState === 1) ws.send(disconnectFrame(NSP));
    ws.close();
  };
  return { admitted, close };
}

async function askQueue(api) {
  const me = await api.call('GET', `/queue/${SHOW_ID}/me`, 'queue');
  if (me.status !== 200) fail('queue', me);
  return me;
}

async function holdSeats(api, pass) {
  const out = await takeSeats({
    loadSeats: async () => {
      const res = await api.call('GET', `/shows/${SHOW_ID}/seats`, 'map');
      return res.status === 200 ? res.body.seats : null;
    },
    hold: async (seatIds) => {
      const res = await api.call('POST', `/shows/${SHOW_ID}/holds`, 'hold', { seatIds }, {
        'x-admission': pass,
      });
      holdMs.add(res.ms);
      if (res.status === 409 && res.body.error === 'taken') holdConflicts.add(1);
      return res;
    },
    rng: Math.random,
  });
  if (out.outcome === 'sold_out') soldOutAt.add(Date.now() - exec.scenario.startTime);
  if (out.outcome === 'gave_up') gaveUp.add(1);
  if (out.outcome === 'error') fail(out.step, out);
  return out.holdId;
}

async function pay(api, holdId) {
  const started = Date.now();
  const res = await api.call('POST', `/holds/${holdId}/pay`, 'pay');
  if (res.status !== 201) return fail('pay', res);
  const intent = res.body.clientSecret.split('_secret_')[0];
  // Time spent typing a card number. The bank's own delay is drawn by the stub.
  await pause(200 + Math.random() * 1300);
  const auth = await api.call('POST', `/stub/intents/${intent}/authorize`, 'authorize', null, {
    'x-bot-key': BOT_KEY,
  });
  if (auth.status !== 201) return fail('authorize', auth);
  while (Date.now() - started < 30_000) {
    await pause(1000);
    const mine = await api.call('GET', `/tickets/mine?show=${SHOW_ID}`, 'confirm');
    if (mine.status === 200 && mine.body.length) {
      payMs.add(Date.now() - started);
      return bought.add(1);
    }
  }
  const hold = await api.call('GET', `/holds/mine?show=${SHOW_ID}`, 'confirm');
  // The stub walks away from some payments, and the hold is then cancelled.
  return hold.status === 404 ? declined.add(1) : fail('confirm', hold);
}

async function buy(api, socket) {
  const joinedAt = Date.now();
  const join = await api.call('POST', `/queue/${SHOW_ID}/join`, 'join');
  if (join.status !== 201) return fail('join', join);
  const pass = await waitForPass({
    pushed: socket.admitted,
    poll: () => askQueue(api),
    deadline: joinedAt + WATCH * 1000,
  });
  if (!pass) return notAdmitted.add(1);
  queueWait.add(Date.now() - joinedAt);
  const holdId = await holdSeats(api, pass);
  if (!holdId) return;
  if (Math.random() < ABANDON) return abandoned.add(1);
  return pay(api, holdId);
}

export default async function () {
  // The arrival rate can start one iteration more than there are fans.
  if (exec.scenario.iterationInTest >= FANS) return;
  const arrived = Date.now();
  const api = client();
  const guest = await api.call('POST', '/fans/me', 'guest', null, { 'x-bot-key': BOT_KEY });
  if (guest.status !== 201) return fail('guest', guest);
  if (!(await openPage(api))) return;
  const socket = watchShow(api.cookie());
  try {
    await buy(api, socket);
    await pause(Math.max(0, arrived + WATCH * 1000 - Date.now()));
  } finally {
    socket.close();
  }
}
