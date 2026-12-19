-- The audit log is append-only for the app: the default privileges from the grants
-- migration gave to_app UPDATE and DELETE on the new table, so take them back.
REVOKE UPDATE, DELETE, TRUNCATE ON "AuditLog" FROM to_app;

-- The app never needs the migration history; only to_owner reads it.
REVOKE ALL ON "_prisma_migrations" FROM to_app;
