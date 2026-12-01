-- Prisma can't express partial or composite-expression indexes, so these live here.

-- One active hold per fan per show; the app relies on this instead of a read-then-write check.
CREATE UNIQUE INDEX "Hold_showId_fanId_active_key" ON "Hold" ("showId", "fanId")
  WHERE "status" IN ('held', 'paying');

-- A charge can post to an account only once, so a replayed webhook can't double-book it.
CREATE UNIQUE INDEX "LedgerEntry_ref_account_key" ON "LedgerEntry" ("ref", "account");

GRANT USAGE ON SCHEMA public TO to_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO to_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO to_app;
ALTER DEFAULT PRIVILEGES FOR ROLE to_owner IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO to_app;
ALTER DEFAULT PRIVILEGES FOR ROLE to_owner IN SCHEMA public
  GRANT USAGE, SELECT ON SEQUENCES TO to_app;
