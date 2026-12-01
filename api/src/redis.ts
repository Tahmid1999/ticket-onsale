import { Injectable, OnApplicationShutdown } from '@nestjs/common';
import Redis from 'ioredis';

export const REDIS = Symbol('REDIS');

// Subclassing lets Nest close the connection on shutdown; a bare factory provider would leak it.
@Injectable()
export class AppRedis extends Redis implements OnApplicationShutdown {
  constructor() {
    super(process.env.REDIS_URL!);
  }

  async onApplicationShutdown() {
    await this.quit();
  }
}
