import { Job, Queue, Worker } from 'bullmq';

export const QUEUES = {
  webhook: 'webhook',
  finish: 'finish',
  capture: 'capture',
  cancel: 'cancel',
  sweep: 'sweep',
  admit: 'admit',
  stub: 'stub',
  diff: 'diff',
  bots: 'bots',
  rollover: 'rollover',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

// BullMQ wants host/port/db, not a URL. Read at call time so tests can point REDIS_URL elsewhere.
function connection() {
  const u = new URL(process.env.REDIS_URL!);
  return {
    host: u.hostname,
    port: Number(u.port),
    db: Number(u.pathname.slice(1) || 0),
  };
}

export function makeQueue(name: QueueName) {
  return new Queue(name, { connection: connection() });
}

export function makeWorker(
  name: QueueName,
  fn: (job: Job) => Promise<unknown>,
) {
  return new Worker(name, fn, { connection: connection() });
}
