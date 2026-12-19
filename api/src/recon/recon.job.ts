import { Injectable, Logger, OnApplicationShutdown } from '@nestjs/common';
import { reconSince } from '../env';
import { KEEP_JOBS, makeQueue, makeWorker, QUEUES } from '../queues';
import { ReconService } from './recon.service';

@Injectable()
export class ReconJob {
  private readonly log = new Logger(ReconJob.name);

  constructor(private readonly recon: ReconService) {}

  async tick() {
    if (!reconSince()) {
      this.log.warn('RECON_SINCE is not set; nightly reconciliation skipped');
      return;
    }
    try {
      await this.recon.run('nightly');
    } catch (e) {
      this.log.error(`nightly reconciliation: ${(e as Error).message}`);
    }
  }
}

@Injectable()
export class ReconSchedule implements OnApplicationShutdown {
  private queue?: ReturnType<typeof makeQueue>;
  private worker?: ReturnType<typeof makeWorker>;

  constructor(private readonly job: ReconJob) {}

  async start() {
    this.queue = makeQueue(QUEUES.recon);
    await this.queue.upsertJobScheduler(
      'recon-nightly',
      { pattern: '0 3 * * *', tz: 'Europe/Berlin' },
      { opts: KEEP_JOBS },
    );
    this.worker = makeWorker(QUEUES.recon, () => this.job.tick());
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
