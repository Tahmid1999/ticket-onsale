import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import type { JobsOptions, Queue } from 'bullmq';
import { makeQueue, QUEUES, type QueueName } from '../queues';

// BullMQ ignores an add whose jobId already exists in any state. Removing jobs once they
// finish means duplicates collapse only while one is pending, and a later trigger (a second
// webhook, the sweeper) still runs. BullMQ refuses ':' in custom ids, hence '-'.
const once = (jobId: string): JobsOptions => ({
  jobId,
  removeOnComplete: true,
  removeOnFail: true,
  attempts: 5,
  backoff: { type: 'exponential', delay: 1000 },
});

@Injectable()
export class PayQueues implements OnApplicationShutdown {
  // Opened on first use: most boots of the API never enqueue, and each queue holds a connection.
  private readonly open = new Map<QueueName, Queue>();

  private queue(name: QueueName) {
    let q = this.open.get(name);
    if (!q) this.open.set(name, (q = makeQueue(name)));
    return q;
  }

  webhook(eventId: string) {
    return this.queue(QUEUES.webhook).add(
      'webhook',
      { eventId },
      once(eventId),
    );
  }

  finish(holdId: string) {
    return this.queue(QUEUES.finish).add(
      'finish',
      { holdId },
      once(`finish-${holdId}`),
    );
  }

  capture(orderId: string) {
    return this.queue(QUEUES.capture).add(
      'capture',
      { orderId },
      once(`capture-${orderId}`),
    );
  }

  cancel(holdId: string) {
    return this.queue(QUEUES.cancel).add(
      'cancel',
      { holdId },
      once(`cancel-${holdId}`),
    );
  }

  async onApplicationShutdown() {
    await Promise.all([...this.open.values()].map((q) => q.close()));
  }
}
