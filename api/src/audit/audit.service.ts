import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';

export type AuditAction =
  | 'show.create'
  | 'price.change'
  | 'refund'
  | 'role.change'
  | 'member.join'
  | 'payout'
  | 'payout_failed'
  | 'workspace.purge'
  | 'door.override'
  | 'view_as';

export type AuditEntry = {
  workspaceId: string | null;
  actor: string;
  role: string;
  action: AuditAction;
  entity: string;
  entityId: string;
  before?: unknown;
  after?: unknown;
};

// Callers pass Prisma rows, so dates become ISO strings the way JSON.stringify writes them.
function toJson(v: unknown) {
  if (v === undefined || v === null) return Prisma.DbNull;
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue;
}

@Injectable()
export class AuditService {
  // Takes the caller's transaction so the audit row commits or rolls back with the change.
  async write(tx: Prisma.TransactionClient, e: AuditEntry): Promise<void> {
    await tx.auditLog.create({
      data: {
        workspaceId: e.workspaceId,
        actor: e.actor,
        role: e.role,
        action: e.action,
        entity: e.entity,
        entityId: e.entityId,
        before: toJson(e.before),
        after: toJson(e.after),
      },
    });
  }
}
