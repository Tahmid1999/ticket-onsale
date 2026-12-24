import { createHash, randomBytes } from 'node:crypto';
import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import { PrismaClient, type Role, type ScanResult } from '@prisma/client';
import request from 'supertest';
import { FixedClock } from '../src/clock';
import { ShowsService } from '../src/shows/shows.service';
import type { TemplateKey } from '../src/shows/venue-templates';
import { TicketsService } from '../src/tickets/tickets.service';
import { bootApi, flushRedis, resetDb } from './helpers';

const DAY = 24 * 3_600_000;
export const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export type Phone = { id: string; token: string };
export type Scan = {
  seq: number;
  ticketId?: string;
  at: Date;
  result?: ScanResult;
  override?: boolean;
};

// The door API with a FixedClock, and shortcuts for what a test needs before the call it checks.
export class DoorWorld {
  readonly clock = new FixedClock();
  readonly db = new PrismaClient();
  app!: INestApplication;
  private n = 0;

  async start() {
    await resetDb();
    await flushRedis();
    this.app = await bootApi({ clock: this.clock });
  }

  async stop() {
    await this.db.$disconnect();
    await this.app.close();
  }

  http() {
    return request(this.app.getHttpServer() as Server);
  }

  async show(template: TemplateKey = 'theatre') {
    const slug = `door-ws-${this.n++}`;
    const ws = await this.db.workspace.create({
      data: { slug, name: slug, isSeeded: false, createdAt: this.clock.now() },
    });
    const venue = await this.db.venue.create({
      data: { workspaceId: ws.id, template, name: 'Hall' },
    });
    return this.app.get(ShowsService).createShow({
      workspaceId: ws.id,
      venueId: venue.id,
      title: `Show of ${slug}`,
      startsAt: new Date(this.clock.now().getTime() + 3_600_000),
      onSaleAt: this.clock.now(),
      mode: 'real',
      kind: 'onsale',
      template,
    });
  }

  async cookie(workspaceId: string, role: Role) {
    const token = randomBytes(32).toString('base64url');
    const expiresAt = new Date(this.clock.now().getTime() + DAY);
    await this.db.invite.create({
      data: { workspaceId, role, tokenHash: sha(token), expiresAt },
    });
    const res = await this.http().post('/org/join').send({ token }).expect(201);
    return String((res.headers['set-cookie'] as unknown as string[])[0]).split(
      ';',
    )[0];
  }

  // One order with a ticket for each seat label.
  async sell(showId: string, labels: string[], simulated = true) {
    const show = await this.db.show.findUniqueOrThrow({
      where: { id: showId },
    });
    const seats = await this.db.seat.findMany({
      where: { showId, label: { in: labels } },
    });
    const fan = await this.db.fan.create({
      data: { displayName: 'Guest 1', ipHash: 'x', isBot: simulated },
    });
    const hold = await this.db.hold.create({
      data: {
        showId,
        fanId: fan.id,
        seatIds: seats.map((s) => s.id),
        provider: simulated ? 'stub' : 'stripe',
        status: 'sold',
      },
    });
    const order = await this.db.order.create({
      data: {
        workspaceId: show.workspaceId,
        showId,
        fanId: fan.id,
        holdId: hold.id,
        totalCents: seats.reduce((n, s) => n + s.priceCents, 0),
        platformFeeCents: 0,
        payment: 'captured',
        isSimulated: simulated,
      },
    });
    await this.db.$transaction((tx) =>
      this.app.get(TicketsService).issue(tx, order.id, seats),
    );
    return this.db.ticket.findMany({
      where: { orderId: order.id },
      orderBy: { seat: { label: 'asc' } },
    });
  }

  revoke(ticketId: string, at = this.clock.now()) {
    return this.db.ticket.update({
      where: { id: ticketId },
      data: { revokedAt: at },
    });
  }

  // Joined straight in the database, so the join limit does not cap how many phones a test has.
  async phone(showId: string, door: number, label = `Phone ${door}`) {
    const show = await this.db.show.findUniqueOrThrow({
      where: { id: showId },
    });
    const token = randomBytes(32).toString('base64url');
    const { id } = await this.db.doorDevice.create({
      data: {
        workspaceId: show.workspaceId,
        showId,
        door,
        label,
        tokenHash: sha(token),
        createdAt: this.clock.now(),
      },
    });
    return { id, token };
  }

  // skewMs is how far the phone's clock is ahead of the server's; `at` is real time.
  batch(phone: Phone, scans: Scan[], skewMs = 0, pending = 0) {
    const local = (d: Date) => new Date(d.getTime() + skewMs).toISOString();
    return this.http()
      .post('/door/batch')
      .set('Authorization', `Bearer ${phone.token}`)
      .send({
        sentAt: local(this.clock.now()),
        pending,
        scans: scans.map((s) => ({
          seq: s.seq,
          ticketId: s.ticketId,
          scannedAt: local(s.at),
          result: s.result ?? 'admitted',
          override: s.override ?? false,
        })),
      });
  }

  manifest(phone: Phone) {
    return this.http()
      .get('/door/manifest')
      .set('Authorization', `Bearer ${phone.token}`);
  }
}
