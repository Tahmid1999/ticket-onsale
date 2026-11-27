import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { CLOCK, type Clock } from '../clock';
import { REDIS } from '../redis';

export const HOOD_CHANNEL = 'hood';

// Detail carries display names only; fan ids and IP hashes stay out of the public stream.
export interface HoodEvent {
  at: string;
  kind: string;
  show?: string;
  detail: Record<string, unknown>;
}

@Injectable()
export class HoodBus {
  constructor(
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  emit(e: Omit<HoodEvent, 'at'>) {
    const event: HoodEvent = { at: this.clock.now().toISOString(), ...e };
    return this.redis.publish(HOOD_CHANNEL, JSON.stringify(event));
  }
}
