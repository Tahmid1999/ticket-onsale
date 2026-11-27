import {
  Inject,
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
import { MOVED_CHANNEL } from '../queue/keys';
import { QueueService } from '../queue/queue.service';
import { REDIS } from '../redis';

type SocketData = { fanId?: string };

const showRoom = (showId: string) => `show:${showId}`;

function fanIdFromHandshake(socket: Socket): string | undefined {
  const header = socket.handshake.headers.cookie ?? '';
  for (const part of header.split(';')) {
    const [name, ...rest] = part.trim().split('=');
    if (name !== FAN_COOKIE) continue;
    const v = signedCookie(
      decodeURIComponent(rest.join('=')),
      process.env.COOKIE_SECRET!,
    );
    return typeof v === 'string' ? v : undefined;
  }
}

@WebSocketGateway({ namespace: '/live' })
export class LiveGateway
  implements OnGatewayInit, OnGatewayConnection, OnApplicationShutdown
{
  @WebSocketServer() private server!: Namespace;
  private readonly sub: Redis;

  constructor(
    private readonly queue: QueueService,
    @Inject(REDIS) redis: Redis,
  ) {
    this.sub = redis.duplicate();
  }

  async afterInit() {
    await this.sub.subscribe(MOVED_CHANNEL);
    this.sub.on('message', (_channel, raw) => {
      const { showId } = JSON.parse(raw) as { showId: string };
      void this.pushQueue(showId);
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
  // and queue reads split across replicas. A room emit through the adapter would reach the
  // same sockets from every replica and send each fan the message twice.
  private async pushQueue(showId: string) {
    const room = showRoom(showId);
    for (const socket of this.server.sockets.values()) {
      const { fanId } = socket.data as SocketData;
      if (!fanId || !socket.rooms.has(room)) continue;
      try {
        const me = await this.queue.me(showId, fanId);
        if (me.state === 'admitted') socket.emit('admitted', { pass: me.pass });
        else socket.emit('queue', { position: me.position, etaSec: me.etaSec });
      } catch (err) {
        // Watching the map without a queue place is normal.
        if (!(err instanceof NotFoundException)) throw err;
      }
    }
  }

  async onApplicationShutdown() {
    await this.sub.quit();
  }
}
