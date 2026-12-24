-- The purge used to take the race workspace for a visitor's and rename it.
UPDATE "Workspace" SET "name" = 'Race', "purgedAt" = NULL WHERE "slug" = 'race' AND "purgedAt" IS NOT NULL;
