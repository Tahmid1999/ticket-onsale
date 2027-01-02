import {
  Inject,
  Logger,
  NotFoundException,
  OnApplicationShutdown,
} from '@nestjs/common';
import {
  ConnectedSocket,
  MessageBody,
  OnGatewayConnection,
  OnGatewayInit,
  SubscribeMessage,
  WebSocketGateway,
  WebSocketServer,
} from '@nestjs/websockets';
import { signedCookie } from 'cookie-parser';
import Redis from 'ioredis';
import type { Namespace, Socket } from 'socket.io';
import { FAN_COOKIE } from '../fans/fan-cookie';
import { AdmissionService } from '../queue/admission.service';
import { MOVED_CHANNEL } from '../queue/keys';
import { QueueService } from '../queue/queue.service';
import { REDIS } from '../redis';

type SocketData = {
  fanId?: string;
  // Per show, the admission this socket already has the pass for.
  passes?: Map<string, number>;
};

const showRoom = (showId: string) => `show:${showId}`;

function fanIdFromHandshake(socket: Socket): string | undefined {
  const header = socket.handshake.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== FAN_COOKIE) continue;
    // A bad escape throws; a handshake with a garbled cookie is just an anonymous socket.
    try {
      const v = signedCookie(
        decodeURIComponent(rest.join('=')),
        process.env.COOKIE_SECRET!,
      );
      return typeof v === 'string' ? v : undefined;
    } catch {
      return undefined;
    }
  }
}

@WebSocketGateway({ namespace: '/live' })
export class LiveGateway
  implements OnGatewayInit, OnGatewayConnection, OnApplicationShutdown
{
  @WebSocketServer() private server!: Namespace;
  private readonly log = new Logger(LiveGateway.name);
  private readonly sub: Redis;

  constructor(
    private readonly queue: QueueService,
    private readonly admission: AdmissionService,
    @Inject(REDIS) redis: Redis,
  ) {
    this.sub = redis.duplicate();
  }

  async afterInit() {
    this.sub.on('message', (_channel, raw) => {
      let showId: string;
      try {
        ({ showId } = JSON.parse(raw) as { showId: string });
      } catch {
        this.log.warn(`ignoring malformed ${MOVED_CHANNEL} message`);
        return;
      }
      // An unhandled rejection would take the whole replica down.
      this.pushQueue(showId).catch((err: Error) => {
        // The show can end between the move and the push.
        if (err instanceof NotFoundException) return;
        // The message only: a Redis error carries its command, and with it the fan ids.
        this.log.error(`queue push for ${showId} failed: ${err.message}`);
      });
    });
    await this.sub.subscribe(MOVED_CHANNEL).catch((err) => {
      this.log.error(`subscribe to ${MOVED_CHANNEL} failed`, err);
    });
  }

  // Anonymous sockets are allowed: anyone may watch a seat map, only fans get queue pushes.
  handleConnection(socket: Socket) {
    const fanId = fanIdFromHandshake(socket);
    if (!fanId) return;
    (socket.data as SocketData).fanId = fanId;
    void socket.join(`fan:${fanId}`);
  }

  @SubscribeMessage('watch')
  async watch(
    @ConnectedSocket() socket: Socket,
    @MessageBody() body: { showId: string },
  ) {
    await socket.join(showRoom(body.showId));
    return { ok: true };
  }

  // Every replica gets queue:moved and serves only the sockets it holds, so the signing
  // and writing split across replicas. A room emit through the adapter would reach the
  // same sockets from every replica and send each fan the message twice.
  private async pushQueue(showId: string) {
    const sockets: Socket[] = [];
    const fanIds = new Set<string>();
    for (const id of this.server.adapter.rooms.get(showRoom(showId)) ?? []) {
      const socket = this.server.sockets.get(id);
      const fanId = (socket?.data as SocketData | undefined)?.fanId;
      if (!socket || !fanId) continue;
      sockets.push(socket);
      fanIds.add(fanId);
    }
    if (fanIds.size === 0) return;
    const places = await this.queue.places(showId, [...fanIds]);
    for (const socket of sockets) {
      const data = socket.data as SocketData;
      const place = places.get(data.fanId!);
      // Watching the map without a place in the queue is normal.
      if (!place) continue;
      if ('position' in place) {
        socket.emit('queue', place);
        continue;
      }
      // The line moves every second and a pass lasts ten minutes: once is enough.
      data.passes ??= new Map();
      if (data.passes.get(showId) === place.admittedAt) continue;
      data.passes.set(showId, place.admittedAt);
      const at = new Date(place.admittedAt);
      socket.emit('admitted', {
        pass: this.admission.sign(data.fanId!, showId, at),
      });
    }
  }

  async onApplicationShutdown() {
    await this.sub.quit();
  }
}
