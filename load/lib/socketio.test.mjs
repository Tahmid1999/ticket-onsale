import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  connectFrame,
  disconnectFrame,
  eventFrame,
  parseFrame,
  PONG,
  socketUrl,
} from './socketio.js';

test('builds a websocket url from the api url', () => {
  assert.equal(
    socketUrl('http://127.0.0.1:8480'),
    'ws://127.0.0.1:8480/socket.io/?EIO=4&transport=websocket',
  );
  assert.equal(
    socketUrl('https://api.example.test/'),
    'wss://api.example.test/socket.io/?EIO=4&transport=websocket',
  );
});

test('encodes connect, event and disconnect for a namespace', () => {
  assert.equal(connectFrame('/live'), '40/live,');
  assert.equal(
    eventFrame('/live', 'watch', { showId: 's1' }),
    '42/live,["watch",{"showId":"s1"}]',
  );
  assert.equal(
    eventFrame('/live', 'watch', { showId: 's1' }, 0),
    '42/live,0["watch",{"showId":"s1"}]',
  );
  assert.equal(disconnectFrame('/live'), '41/live,');
  assert.equal(PONG, '3');
});

test('parses the engine frames', () => {
  assert.equal(parseFrame('0{"sid":"a","pingInterval":25000}').type, 'open');
  assert.equal(parseFrame('2').type, 'ping');
});

test('parses connect, ack, event and errors', () => {
  assert.deepEqual(parseFrame('40/live,{"sid":"b"}'), {
    type: 'connect',
    nsp: '/live',
  });
  assert.deepEqual(parseFrame('43/live,0[{"ok":true}]'), {
    type: 'ack',
    nsp: '/live',
    id: 0,
    args: [{ ok: true }],
  });
  assert.deepEqual(parseFrame('42/live,["admitted",{"pass":"p"}]'), {
    type: 'event',
    nsp: '/live',
    name: 'admitted',
    data: { pass: 'p' },
  });
  assert.equal(parseFrame('44/live,{"message":"no"}').type, 'error');
});

test('a frame it does not know or cannot read is ignored', () => {
  assert.equal(parseFrame('6').type, 'other');
  assert.equal(parseFrame('42/live,[broken').type, 'other');
});
