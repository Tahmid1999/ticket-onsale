import {
  Injectable,
  OnApplicationShutdown,
  OnModuleInit,
} from '@nestjs/common';
import { PrismaClient } from '@prisma/client';
import { tenantExtension } from './tenancy/tenant-prisma';

@Injectable()
export class PrismaService
  extends PrismaClient
  implements OnModuleInit, OnApplicationShutdown
{
  private tenant?: ReturnType<typeof tenantExtension>;

  forTenant() {
    this.tenant ??= tenantExtension(this);
    return this.tenant;
  }

  onModuleInit() {
    return this.$connect();
  }

  // Not in onModuleDestroy: that is where the jobs stop, and a sale may still be in a transaction.
  onApplicationShutdown() {
    return this.$disconnect();
  }
}
