import type { Server } from 'http';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaClient } from '@prisma/client';
import { PrismaService } from '../src/prisma.service';
import { theatre500 } from '../src/shows/venue-templates';
import { ShowsService } from '../src/shows/shows.service';
import { bootApi, resetDb } from './helpers';

describe('theatre500', () => {
  const seats = theatre500();
  const byLabel = (l: string) => seats.find((s) => s.label === l)!;

  it('has 500 seats split 150/200/150', () => {
    expect(seats).toHaveLength(500);
    expect(seats.filter((s) => s.section === 'L')).toHaveLength(150);
    expect(seats.filter((s) => s.section === 'C')).toHaveLength(200);
    expect(seats.filter((s) => s.section === 'R')).toHaveLength(150);
  });

  it('prices and doors follow the tiers', () => {
    expect(byLabel('C-1-01')).toMatchObject({ priceCents: 5800, door: 2 });
    expect(byLabel('L-6-15')).toMatchObject({ priceCents: 2900, door: 1 });
  });
});

describe('seat map read', () => {
  let app: INestApplication;
  let db: PrismaClient;
  let showId: string;

  beforeAll(async () => {
    await resetDb();
    app = await bootApi();
    db = new PrismaClient();
    const ws = await db.workspace.create({
      data: { slug: 'w', name: 'W', isSeeded: true },
    });
    const venue = await db.venue.create({
      data: { workspaceId: ws.id, template: 'theatre500', name: 'Hall' },
    });
    const show = await app.get(ShowsService).createShow({
      workspaceId: ws.id,
      venueId: venue.id,
      title: 'Evening',
      startsAt: new Date('2026-12-20T19:00:00Z'),
      onSaleAt: new Date('2026-12-01T10:00:00Z'),
      mode: 'real',
      kind: 'onsale',
    });
    showId = show.id;
  });

  afterAll(async () => {
    await db.$disconnect();
    await app.close();
  });

  afterEach(() => jest.restoreAllMocks());

  const http = () => request(app.getHttpServer() as Server);

  it('returns 500 free seats at version 0', async () => {
    const res = await http().get(`/shows/${showId}/seats`).expect(200);
    const body = res.body as { v: number; seats: unknown[][] };
    expect(body.v).toBe(0);
    expect(body.seats).toHaveLength(500);
    expect(body.seats.every((s) => s[2] === 'free')).toBe(true);
    expect(body.seats[0]).toHaveLength(5);
  });

  it('describes the show with its price tiers', async () => {
    const res = await http().get(`/shows/${showId}`).expect(200);
    const body = res.body as {
      prices: { cents: number }[];
      venue: unknown;
      kind: string;
    };
    expect(body.prices.map((p) => p.cents).sort()).toEqual([2900, 4200, 5800]);
    expect(body.venue).toMatchObject({ name: 'Hall' });
    // The web page decides on this whether to offer a buy flow at all.
    expect(body).toMatchObject({ kind: 'onsale' });
    // The hold ring needs the full length, not only the end time a hold carries.
    expect(body).toMatchObject({ holdMs: 480_000, payingMs: 300_000 });
  });

  it('gives a race show its own hold and pay lengths', async () => {
    const show = await db.show.findUniqueOrThrow({ where: { id: showId } });
    const race = await app.get(ShowsService).createShow({
      workspaceId: show.workspaceId,
      venueId: show.venueId,
      title: 'Race',
      startsAt: show.startsAt,
      onSaleAt: show.onSaleAt,
      mode: 'naive',
      kind: 'race',
    });
    const res = await http().get(`/shows/${race.id}`).expect(200);
    expect(res.body).toMatchObject({ holdMs: 20_000, payingMs: 10_000 });
  });

  it('404s on an unknown show', async () => {
    await http().get('/shows/nope/seats').expect(404);
    await http().get('/shows/nope').expect(404);
  });

  it('shares map reads between fans who ask together', async () => {
    const shows = app.get(ShowsService);
    const reads = jest.spyOn(app.get(PrismaService), '$transaction');
    const maps = await Promise.all(
      Array.from({ length: 20 }, () => shows.seatMap(showId)),
    );
    expect(maps.every((m) => m.seats.length === 500)).toBe(true);
    // One for the first fan, one for everyone who came while it ran.
    expect(reads.mock.calls.length).toBeLessThanOrEqual(2);
  });

  it('never answers with a map older than the question', async () => {
    const shows = app.get(ShowsService);
    const prisma = app.get(PrismaService);
    const read = prisma.$transaction.bind(prisma) as (
      ...args: unknown[]
    ) => Promise<unknown>;
    let release!: () => void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const hasRead = new Promise<void>((resolve) => {
      jest
        .spyOn(prisma, '$transaction')
        .mockImplementationOnce(async (...args: unknown[]) => {
          const out = await read(...args);
          resolve();
          await released;
          return out;
        });
    });

    const early = shows.seatMap(showId);
    await hasRead;
    const seat = await db.seat.findFirstOrThrow({ where: { showId } });
    await db.$transaction([
      db.seat.update({ where: { id: seat.id }, data: { status: 'held' } }),
      db.show.update({
        where: { id: showId },
        data: { seatVersion: { increment: 1 } },
      }),
    ]);
    const late = shows.seatMap(showId);
    release();

    expect((await late).v).toBe((await early).v + 1);
    expect((await late).seats.find((s) => s[0] === seat.id)).toContain('held');
  });

  it('a failed map read takes nobody else down with it', async () => {
    const shows = app.get(ShowsService);
    jest
      .spyOn(app.get(PrismaService), '$transaction')
      .mockRejectedValueOnce(new Error('no connection'));
    const failing = shows.seatMap(showId);
    const waiting = shows.seatMap(showId);
    await expect(failing).rejects.toThrow('no connection');
    expect((await waiting).seats).toHaveLength(500);
    expect((await shows.seatMap(showId)).seats).toHaveLength(500);
  });
});
