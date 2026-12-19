import { createHash, randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  GoneException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import type { Prisma, Role } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { CLOCK, type Clock } from '../clock';
import { DEV_WEB_ORIGIN } from '../app.setup';
import { PrismaService } from '../prisma.service';
import { TX_OPTIONS } from '../tx-options';
import { effectiveRole, type OrgCtx } from './roles.decorator';

const INVITE_TTL_MS = 24 * 3_600_000;
const ROLES: Role[] = ['owner', 'manager', 'box_office', 'door'];
const sha = (t: string) => createHash('sha256').update(t).digest('hex');

export function parseRole(v: unknown): Role {
  if (typeof v !== 'string' || !ROLES.includes(v as Role)) {
    throw new BadRequestException({ code: 'bad_role' });
  }
  return v as Role;
}

@Injectable()
export class MembersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async createInvite(org: OrgCtx, role: Role) {
    const token = randomBytes(32).toString('base64url');
    await this.prisma.forTenant().invite.create({
      data: {
        workspaceId: org.workspaceId,
        role,
        tokenHash: sha(token),
        expiresAt: new Date(this.clock.now().getTime() + INVITE_TTL_MS),
      },
    });
    return {
      url: `${process.env.WEB_ORIGIN || DEV_WEB_ORIGIN}/en/org/join?t=${token}`,
    };
  }

  join(token: unknown) {
    const now = this.clock.now();
    const tokenHash = sha(typeof token === 'string' ? token : '');
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.invite.updateMany({
        where: { tokenHash, usedAt: null, expiresAt: { gt: now } },
        data: { usedAt: now },
      });
      if (claimed.count === 0) throw new GoneException({ code: 'invite_gone' });
      const invite = await tx.invite.findUniqueOrThrow({
        where: { tokenHash },
      });
      const count = await tx.member.count({
        where: { workspaceId: invite.workspaceId },
      });
      const member = await tx.member.create({
        data: {
          workspaceId: invite.workspaceId,
          role: invite.role,
          label: `${invite.role} ${count + 1}`,
        },
      });
      await this.audit.write(tx, {
        workspaceId: member.workspaceId,
        actor: member.id,
        role: member.role,
        action: 'member.join',
        entity: 'member',
        entityId: member.id,
        after: { role: member.role },
      });
      return member;
    }, TX_OPTIONS);
  }

  async list() {
    const rows = await this.prisma.forTenant().member.findMany({
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      select: { id: true, role: true, label: true, createdAt: true },
    });
    return rows.map((m) => ({
      id: m.id,
      role: m.role,
      label: m.label,
      joinedAt: m.createdAt,
    }));
  }

  changeRole(org: OrgCtx, id: string, role: Role) {
    return this.prisma.forTenant().$transaction(async (tx) => {
      const target = await tx.member.findFirst({ where: { id } });
      if (!target) throw new NotFoundException();
      if (target.role === 'owner' && role !== 'owner') {
        // Two owners demoting each other at once would both count 2 owners; lock the workspace first.
        await tx.$executeRaw`SELECT 1 FROM "Workspace" WHERE id = ${org.workspaceId} FOR UPDATE`;
        const owners = await tx.member.count({ where: { role: 'owner' } });
        if (owners === 1) throw new ConflictException({ code: 'last_owner' });
      }
      const member = await tx.member.update({ where: { id }, data: { role } });
      await this.audit.write(tx as unknown as Prisma.TransactionClient, {
        workspaceId: org.workspaceId,
        actor: org.memberId,
        role: org.role,
        action: 'role.change',
        entity: 'member',
        entityId: id,
        before: { role: target.role },
        after: { role: member.role },
      });
      return member;
    }, TX_OPTIONS);
  }

  async viewAs(org: OrgCtx, viewAs: Role | null) {
    await this.prisma.$transaction(
      (tx) =>
        this.audit.write(tx, {
          workspaceId: org.workspaceId,
          actor: org.memberId,
          role: org.role,
          action: 'view_as',
          entity: 'member',
          entityId: org.memberId,
          after: { viewAs },
        }),
      TX_OPTIONS,
    );
    return { effectiveRole: effectiveRole(org.role, viewAs) };
  }
}
