// The handful of Engine.IO v4 and Socket.IO v5 frames a fan needs, as strings, so k6's plain
// WebSocket can talk to the gateway.

export const PONG = '3';

export function socketUrl(apiUrl) {
  const base = apiUrl.replace(/\/+$/, '').replace(/^http/, 'ws');
  return `${base}/socket.io/?EIO=4&transport=websocket`;
}

export const connectFrame = (nsp) => `40${nsp},`;
export const disconnectFrame = (nsp) => `41${nsp},`;

export function eventFrame(nsp, name, data, ackId) {
  return `42${nsp},${ackId ?? ''}${JSON.stringify([name, data])}`;
}

// `<namespace>,<ack id><json>`; the namespace part is absent on the root one.
function parsePacket(text) {
  const m = /^(?:(\/[^,]*),)?(\d*)([\s\S]*)$/.exec(text);
  return {
    nsp: m[1] || '/',
    id: m[2] === '' ? undefined : Number(m[2]),
    json: m[3] ? JSON.parse(m[3]) : undefined,
  };
}

function parseMessage(kind, rest) {
  const { nsp, id, json } = parsePacket(rest);
  if (kind === '0') return { type: 'connect', nsp };
  if (kind === '2') return { type: 'event', nsp, name: json[0], data: json[1] };
  if (kind === '3') return { type: 'ack', nsp, id, args: json };
  if (kind === '4') return { type: 'error', nsp, data: json };
  return { type: 'other' };
}

export function parseFrame(frame) {
  if (frame[0] === '2') return { type: 'ping' };
  try {
    if (frame[0] === '0') return { type: 'open', data: JSON.parse(frame.slice(1)) };
    if (frame[0] === '4') return parseMessage(frame[1], frame.slice(2));
  } catch (e) {
    return { type: 'other' };
  }
  return { type: 'other' };
}
