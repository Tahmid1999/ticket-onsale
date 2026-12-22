import {
  Inject,
  Injectable,
  Logger,
  OnApplicationShutdown,
} from '@nestjs/common';
import type { Job, Queue, Worker } from 'bullmq';
import { CLOCK, type Clock } from '../clock';
import { makeQueue, makeWorker, QUEUES } from '../queues';
import { ConnectService } from './connect.service';

export const CONNECT_CREATE = 'connect.create';
export const CONNECT_REFRESH = 'connect.refresh';

const REFRESH_EVERY_MS = 5000;
const REFRESH_FOR_MS = 10 * 60_000;

export type CreateData = { workspaceId: string; ip?: string };
type RefreshData = { workspaceId: string; until: number };

// The ip goes to Stripe as the terms acceptance, so the job is not kept once it ends.
export function addConnectCreate(
  queue: Queue,
  workspaceId: string,
  ip?: string,
) {
  const data: CreateData = { workspaceId, ip };
  return queue.add(CONNECT_CREATE, data, {
    // BullMQ refuses ':' in custom ids.
    jobId: `connect-create-${workspaceId}`,
    attempts: 5,
    backoff: { type: 'fixed', delay: 5000 },
    removeOnComplete: true,
    removeOnFail: true,
  });
}

@Injectable()
export class ConnectJob implements OnApplicationShutdown {
  private readonly log = new Logger(ConnectJob.name);
  private worker?: Worker;
  private queue?: Queue;

  constructor(
    private readonly connect: ConnectService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  start() {
    this.worker = makeWorker(QUEUES.connect, (j) => this.run(j));
    // Failed jobs are not kept (see above), so this line is the record.
    this.worker.on('failed', (j, e) =>
      this.log.warn(
        `${j?.name} ${(j?.data as CreateData | undefined)?.workspaceId} try ${j?.attemptsMade}: ${e.message}`,
      ),
    );
  }

  async run(job: Job) {
    if (job.name === CONNECT_CREATE) {
      const { workspaceId, ip } = job.data as CreateData;
      await this.connect.create(workspaceId, ip);
      const now = this.clock.now().getTime();
      return this.refreshLater(workspaceId, now + REFRESH_FOR_MS);
    }
    const { workspaceId, until } = job.data as RefreshData;
    // One failed status check must not end the polling, or the account never reaches stuck.
    const state = await this.connect.refresh(workspaceId).catch((e: Error) => {
      this.log.warn(`refresh ${workspaceId}: ${e.message}`);
      return 'unknown';
    });
    if (state === 'active') return state;
    if (this.clock.now().getTime() < until) {
      await this.refreshLater(workspaceId, until);
      return state;
    }
    // Polling ends here; payouts for real orders wait until someone looks at it.
    await this.connect.markStuck(workspaceId);
    return 'stuck';
  }

  private refreshLater(workspaceId: string, until: number) {
    this.queue ??= makeQueue(QUEUES.connect);
    const data: RefreshData = { workspaceId, until };
    return this.queue.add(CONNECT_REFRESH, data, {
      delay: REFRESH_EVERY_MS,
      removeOnComplete: true,
    });
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
  }
}
