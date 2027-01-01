-- The purge used to leave the hash of a visitor's address, the venue name they typed and,
-- in the audit log, the show title. The app can't change that log; its owner can.
UPDATE "Workspace" SET "createdIpHash" = NULL WHERE "purgedAt" IS NOT NULL;

UPDATE "Venue" v SET "name" = 'purged venue'
FROM "Workspace" w
WHERE w."id" = v."workspaceId" AND w."purgedAt" IS NOT NULL;

UPDATE "AuditLog" SET "after" = "after" - 'title' WHERE "action" = 'show.create';
UPDATE "AuditLog" SET "before" = NULL WHERE "action" = 'workspace.purge';
