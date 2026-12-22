import { createHmac } from 'crypto';
import {
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { CLOCK, type Clock } from '../clock';
import { PrismaService } from '../prisma.service';
import { RNG } from '../queue/queue.service';
import { raceTimeScale } from '../race/time-scale';
import {
  CaptureRefused,
  type Intent,
  type IntentStatus,
  type PaymentProvider,
} from './payment-provider';
import { drawAuthorize, type Draw } from './stub-latency';

type Row = {
  id: string;
  amountCents: number;
  captureMethod: string;
  status: string;
  chargeId: string | null;
  holdId: string | null;
};

// Keyed, because the idempotency key is built from the hold id and the hold id is public
// on the ops view; an unkeyed hash would let anyone compute the intent id, and so its
// client secret. Still the same id for the same key, so createIntent stays idempotent.
const digest = (s: string) =>
  createHmac(
    'sha256',
    process.env.STUB_WEBHOOK_SECRET || process.env.COOKIE_SECRET!,
  )
    .update(s)
    .digest('hex')
    .slice(0, 24);

const toIntent = (r: Row): Intent => ({
  id: r.id,
  status: r.status as IntentStatus,
  amountCents: r.amountCents,
  clientSecret: `${r.id}_secret_stub`,
  chargeId: r.chargeId,
});

// Same shape Stripe sends, so the webhook route has one code path for both providers.
export function stubEvent(r: Row, type: string, now: Date) {
  return JSON.stringify({
    id: `evt_stub_${r.id}_${type.split('.').pop()}`,
    object: 'event',
    type,
    created: Math.floor(now.getTime() / 1000),
    data: {
      object: {
        id: r.id,
        object: 'payment_intent',
        status: r.status,
        amount: r.amountCents,
        capture_method: r.captureMethod,
        metadata: { holdId: r.holdId },
        latest_charge: r.chargeId,
      },
    },
  });
}

export const stubFeeCents = (grossCents: number) =>
  Math.round(grossCents * 0.015) + 25;

@Injectable()
export class StubProvider implements PaymentProvider {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(RNG) private readonly rng: () => number,
  ) {}

  private async load(id: string) {
    const row = await this.prisma.stubIntent.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('unknown intent');
    return row;
  }

  async createIntent(a: {
    amountCents: number;
    captureMethod: 'manual' | 'automatic';
    holdId: string;
    idempotencyKey: string;
  }) {
    const id = `pi_stub_${digest(a.idempotencyKey)}`;
    const hold = await this.prisma.hold.findUnique({
      where: { id: a.holdId },
      select: { showId: true },
    });
    const row = await this.prisma.stubIntent.upsert({
      where: { id },
      update: {},
      create: {
        id,
        amountCents: a.amountCents,
        captureMethod: a.captureMethod,
        status: 'requires_payment_method',
        outcome: 'authorize',
        holdId: a.holdId,
        showId: hold?.showId,
      },
    });
    return toIntent(row);
  }

  async retrieve(id: string) {
    return toIntent(await this.load(id));
  }

  async captured(id: string) {
    const row = await this.load(id);
    if (row.status !== 'succeeded' || !row.chargeId) return null;
    return { chargeId: row.chargeId, feeCents: stubFeeCents(row.amountCents) };
  }

  // Stands in for the card form: the intent shows `processing` until the drawn delay passes,
  // which is the window the sweeper has to handle.
  async stubAuthorize(id: string, draw?: Draw) {
    const row = await this.load(id);
    if (row.status !== 'requires_payment_method') {
      throw new ConflictException(
        `intent is ${row.status}, not requires_payment_method`,
      );
    }
    let d = draw;
    if (!d) {
      const show = row.showId
        ? await this.prisma.show.findUnique({
            where: { id: row.showId },
            select: { kind: true },
          })
        : null;
      const race = show?.kind === 'race';
      d = drawAuthorize(this.rng, race ? 'race' : 'real');
      // Shrunk with the race's hold, so a slow bank screen still outlasts it.
      if (race) d = { ...d, delayMs: Math.round(d.delayMs * raceTimeScale()) };
    }
    const authorizeAt = new Date(this.clock.now().getTime() + d.delayMs);
    // The status guard makes two concurrent authorizes race on one row, not both win.
    const { count } = await this.prisma.stubIntent.updateMany({
      where: { id, status: 'requires_payment_method' },
      data: { status: 'processing', authorizeAt, outcome: d.outcome },
    });
    if (!count)
      throw new ConflictException(
        'intent is no longer requires_payment_method',
      );
    return { status: 'processing' as const, authorizeAt };
  }

  // The state machine is already idempotent, so the interface's idempotency key is not needed here.
  async capture(id: string): Promise<{ chargeId: string; feeCents: number }> {
    const row = await this.load(id);
    const feeCents = stubFeeCents(row.amountCents);
    if (row.status === 'succeeded' && row.chargeId) {
      return { chargeId: row.chargeId, feeCents };
    }
    if (row.status !== 'requires_capture') {
      throw new CaptureRefused(`stub intent ${id} is ${row.status}`);
    }
    const chargeId = `ch_stub_${id.slice(8)}`;
    const done = { ...row, status: 'succeeded', chargeId };
    const { count } = await this.prisma.stubIntent.updateMany({
      where: { id, status: 'requires_capture' },
      data: {
        status: 'succeeded',
        chargeId,
        pendingEvent: stubEvent(
          done,
          'payment_intent.succeeded',
          this.clock.now(),
        ),
      },
    });
    if (!count) return this.capture(id);
    return { chargeId, feeCents };
  }

  // Ids come from the key alone, so a repeated call returns the same id with no stored state.
  refund(_chargeId: string, idempotencyKey: string) {
    return Promise.resolve({ refundId: `sim_re_${digest(idempotencyKey)}` });
  }

  // Charge id to transfer id, so findTransfer can answer like Stripe's list would.
  // Per process and lost on restart; a retry then sends again with the same id.
  // Bots pay out all day, so only the newest entries are kept.
  private readonly transfers = new Map<string, string>();

  transfer(a: {
    amountCents: number;
    chargeId: string;
    destination: string | null;
    transferGroup: string;
    idempotencyKey: string;
  }) {
    const transferId = `sim_tr_${digest(a.idempotencyKey)}`;
    this.transfers.set(a.chargeId, transferId);
    if (this.transfers.size > 10_000) {
      const [oldest] = this.transfers.keys();
      this.transfers.delete(oldest);
    }
    return Promise.resolve({ transferId });
  }

  findTransfer(a: { chargeId: string }) {
    const transferId = this.transfers.get(a.chargeId);
    return Promise.resolve(transferId ? { transferId } : null);
  }

  async cancel(id: string) {
    const row = await this.load(id);
    if (row.status === 'canceled') return;
    if (row.status === 'succeeded') {
      throw new CaptureRefused(`stub intent ${id} already succeeded`);
    }
    const done = { ...row, status: 'canceled' };
    await this.prisma.stubIntent.updateMany({
      where: { id, status: { not: 'succeeded' } },
      data: {
        status: 'canceled',
        pendingEvent: stubEvent(
          done,
          'payment_intent.canceled',
          this.clock.now(),
        ),
      },
    });
  }
}
