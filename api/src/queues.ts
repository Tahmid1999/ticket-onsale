import { Job, Queue, Worker, type WorkerOptions } from 'bullmq';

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
  raceCleanup: 'race-cleanup',
  connect: 'connect',
  refundRepair: 'refund-repair',
  payout: 'payout',
  recon: 'recon',
  purge: 'purge',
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

// BullMQ keeps every finished job unless told otherwise. The 250 ms tickers alone finish
// about 700k jobs a day, and production Redis is 200 MB with noeviction: once it is full,
// every write fails. Jobs that set their own removal (the pay and bot queues) keep theirs.
export const KEEP_JOBS = {
  removeOnComplete: { count: 100 },
  removeOnFail: { count: 1000 },
};

export function makeQueue(name: QueueName) {
  return new Queue(name, {
    connection: connection(),
    defaultJobOptions: KEEP_JOBS,
  });
}

// Close it in onModuleDestroy. Postgres, Redis and the queues a job writes to close one phase
// later, so closing waits for the running job instead of cutting it off.
export function makeWorker(
  name: QueueName,
  fn: (job: Job) => Promise<unknown>,
  opts: Omit<WorkerOptions, 'connection'> = {},
) {
  return new Worker(name, fn, {
    ...KEEP_JOBS,
    ...opts,
    connection: connection(),
  });
}
