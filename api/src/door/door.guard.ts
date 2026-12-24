import { createHash } from 'node:crypto';
import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { DoorDevice } from '@prisma/client';
import type { Request } from 'express';
import { PrismaService } from '../prisma.service';

export type DoorRequest = Request & { door: DoorDevice };

// Codes and tokens are random, so a plain hash is enough and can be looked up by index.
export const hashSecret = (secret: string) =>
  createHash('sha256').update(secret).digest('hex');

// One answer for every dead token: the app drops it and asks for a code again.
export const deviceRevoked = () =>
  new UnauthorizedException({ code: 'device_revoked' });

@Injectable()
export class DoorGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<DoorRequest>();
    const token = /^Bearer (\S+)$/i.exec(req.headers.authorization ?? '')?.[1];
    if (!token) throw deviceRevoked();
    const found = await this.prisma.doorDevice.findUnique({
      where: { tokenHash: hashSecret(token) },
      include: { workspace: { select: { purgedAt: true } } },
    });
    if (!found || found.revokedAt || found.workspace.purgedAt) {
      throw deviceRevoked();
    }
    req.door = found;
    return true;
  }
}
