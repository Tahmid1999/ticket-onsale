import { INestApplication } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import { createAdapter } from '@socket.io/redis-adapter';
import Redis from 'ioredis';
import type { Server, ServerOptions } from 'socket.io';

// Two API replicas each hold only their own sockets; the adapter relays a room emit from
// the worker (or the other replica) to the sockets held here.
export class RedisIoAdapter extends IoAdapter {
  private readonly pub = new Redis(process.env.REDIS_URL!);
  private readonly sub = this.pub.duplicate();

  constructor(
    app: INestApplication,
    private readonly origins: string[],
  ) {
    super(app);
  }

  createIOServer(port: number, options?: ServerOptions) {
    const server = super.createIOServer(port, {
      ...options,
      cors: { origin: this.origins, credentials: true },
    }) as Server;
    server.adapter(createAdapter(this.pub, this.sub));
    return server;
  }

  async dispose() {
    await super.dispose();
    await Promise.all([this.pub.quit(), this.sub.quit()]);
  }
}
