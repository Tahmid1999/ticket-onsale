import { Inject, Injectable, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../redis';
import { HOOD_CHANNEL, type HoodEvent } from '../seats/hood-bus';

// Detail keys the public stream may carry. Anything else, a fan id or an IP hash that a
// later emitter might add by mistake, is dropped before it leaves the process.
const DETAIL_KEYS = new Set([
  'fan',
  'seats',
  'provider',
  'reason',
  'cents',
  'sim',
  'result',
  'ms',
  'door',
  'scans',
  'admitted',
]);

export function redact(raw: string): HoodEvent | null {
  let e: Record<string, unknown>;
  try {
    e = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  const detail: Record<string, unknown> = {};
  const given = (e.detail ?? {}) as Record<string, unknown>;
  for (const [k, v] of Object.entries(given)) {
    if (DETAIL_KEYS.has(k) && (v === null || typeof v !== 'object')) {
      detail[k] = v;
    }
  }
  return {
    at: String(e.at),
    kind: String(e.kind),
    ...(typeof e.show === 'string' && { show: e.show }),
    detail,
  };
}

type Listener = (e: HoodEvent) => void;

// One Redis subscriber per API process however many browsers are watching; it is opened
// by the first client and closed with the app.
@Injectable()
export class HoodStream implements OnApplicationShutdown {
  private readonly listeners = new Set<Listener>();
  private sub?: Promise<Redis>;

  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async watch(listener: Listener) {
    this.sub ??= this.connect();
    await this.sub;
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private async connect() {
    const sub = this.redis.duplicate();
    sub.on('message', (_channel, message) => {
      const event = redact(message);
      if (event) for (const l of this.listeners) l(event);
    });
    await sub.subscribe(HOOD_CHANNEL);
    return sub;
  }

  async onApplicationShutdown() {
    await (await this.sub)?.quit();
  }
}
