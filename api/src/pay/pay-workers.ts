import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import type { Job, Worker } from 'bullmq';
import { makeWorker, QUEUES } from '../queues';
import { CaptureJob } from './capture.job';
import { FinishService } from './finish.service';
import { WebhookJob } from './webhook.job';

@Injectable()
export class PayWorkers implements OnApplicationShutdown {
  private workers: Worker[] = [];

  constructor(
    private readonly webhook: WebhookJob,
    private readonly finish: FinishService,
    private readonly capture: CaptureJob,
  ) {}

  start() {
    this.workers = [
      makeWorker(QUEUES.webhook, (j: Job<{ eventId: string }>) =>
        this.webhook.run(j.data.eventId),
      ),
      makeWorker(QUEUES.finish, (j: Job<{ holdId: string }>) =>
        this.finish.finish(j.data.holdId),
      ),
      makeWorker(QUEUES.capture, (j: Job<{ orderId: string }>) =>
        this.capture.run(j.data.orderId),
      ),
      makeWorker(QUEUES.cancel, (j: Job<{ holdId: string }>) =>
        this.finish.cancelIntent(j.data.holdId),
      ),
    ];
  }

  async onApplicationShutdown() {
    await Promise.all(this.workers.map((w) => w.close()));
  }
}
