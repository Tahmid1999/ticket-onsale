import { randomUUID, createPrivateKey, createPublicKey } from 'node:crypto';
import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import type { Prisma, Seat, Ticket } from '@prisma/client';
import { PrismaService } from '../prisma.service';
import { signTicket } from './signing';

@Injectable()
export class TicketsService {
  private privatePem?: string;

  constructor(private readonly db: PrismaService) {}

  // Loaded on first use, so tests and boots that never touch tickets need no key.
  private get privateKeyPem(): string {
    if (!this.privatePem) {
      const b64 = process.env.TICKET_SIGNING_KEY;
      if (!b64) {
        throw new ServiceUnavailableException('TICKET_SIGNING_KEY is not set');
      }
      this.privatePem = Buffer.from(b64, 'base64').toString('utf8');
    }
    return this.privatePem;
  }

  publicKeyPem(): string {
    return createPublicKey(createPrivateKey(this.privateKeyPem))
      .export({ type: 'spki', format: 'pem' })
      .toString();
  }

  async issue(
    tx: Prisma.TransactionClient,
    orderId: string,
    seats: Seat[],
  ): Promise<Ticket[]> {
    const key = this.privateKeyPem;
    const rows = seats.map((seat) => {
      const id = randomUUID();
      const qr = signTicket(
        { t: id, s: seat.showId, d: seat.door, seat: seat.label, v: 1 },
        key,
      );
      const [payload, signature] = qr.split('.');
      return {
        id,
        orderId,
        seatId: seat.id,
        door: seat.door,
        payload,
        signature,
      };
    });
    await tx.ticket.createMany({ data: rows });
    return tx.ticket.findMany({
      where: { id: { in: rows.map((r) => r.id) } },
      orderBy: { seat: { label: 'asc' } },
    });
  }

  async mine(fanId: string, showId: string) {
    const tickets = await this.db.ticket.findMany({
      // A refunded order's tickets are revoked; the fan must not keep a scannable QR.
      where: { order: { fanId, showId }, revokedAt: null },
      include: { seat: { select: { label: true } } },
    });
    return tickets
      .map((t) => ({
        id: t.id,
        label: t.seat.label,
        door: t.door,
        qr: `${t.payload}.${t.signature}`,
      }))
      .sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
  }
}
