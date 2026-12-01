import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import type { JobsOptions, Queue } from 'bullmq';
import { makeQueue, QUEUES, type QueueName } from '../queues';

// BullMQ ignores an add whose jobId already exists in any state. Removing jobs once they
// finish means duplicates collapse only while one is pending, and a later trigger (a second
// webhook, the sweeper) still runs. BullMQ refuses ':' in custom ids, hence '-'.
const once = (jobId: string, attempts = 5, delay = 1000): JobsOptions => ({
  jobId,
  removeOnComplete: true,
  removeOnFail: true,
  attempts,
  backoff: { type: 'exponential', delay },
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
      // An authorized order waits on this job alone, so it rides out a provider outage:
      // 10 tries 2 s apart, doubling, span about 17 minutes.
      once(`capture-${orderId}`, 10, 2000),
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
