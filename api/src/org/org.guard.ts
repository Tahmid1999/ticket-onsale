import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Role } from '@prisma/client';
import type { Request } from 'express';
import { CLOCK, type Clock } from '../clock';
import { isAdmin } from '../ops/admin-auth';
import { PrismaService } from '../prisma.service';
import { readOrgCookie } from './org-cookie';
import { effectiveRole, ROLES_KEY, type OrgCtx } from './roles.decorator';

type OrgRequest = Request & { org: OrgCtx };

@Injectable()
export class OrgGuard implements CanActivate {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(CLOCK) private readonly clock: Clock,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest<OrgRequest>();
    const cookie = readOrgCookie(req, this.clock);
    const member = cookie
      ? await this.prisma.member.findUnique({
          where: { id: cookie.memberId },
          include: { workspace: true },
        })
      : null;

    if (cookie && member && !member.workspace.purgedAt) {
      req.org = {
        memberId: member.id,
        workspaceId: member.workspaceId,
        role: member.role,
        effectiveRole: effectiveRole(member.role, cookie.viewAs),
        viewAs: cookie.viewAs,
        isAdmin: false,
      };
    } else if (!member && req.method === 'GET' && isAdmin(req, this.clock)) {
      // Platform admins may read any workspace, never change one.
      req.org = {
        memberId: 'admin',
        workspaceId: typeof req.query.ws === 'string' ? req.query.ws : '',
        role: 'owner',
        effectiveRole: 'owner',
        viewAs: null,
        isAdmin: true,
      };
    } else {
      throw new UnauthorizedException();
    }

    const roles = this.reflector.getAllAndOverride<Role[] | undefined>(
      ROLES_KEY,
      [ctx.getHandler(), ctx.getClass()],
    );
    if (roles && !roles.includes(req.org.effectiveRole)) {
      throw new ForbiddenException({ code: 'role_forbidden' });
    }
    return true;
  }
}
