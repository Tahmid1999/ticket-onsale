-- Indexes only. The public ops view lists the newest ledger entries and webhook events,
-- the active holds and the seats of those holds on every poll; without these each poll
-- reads whole tables. LedgerEntry(ref) is already served by the unique (ref, account) index.
CREATE INDEX "LedgerEntry_createdAt_idx" ON "LedgerEntry"("createdAt");
CREATE INDEX "StripeEvent_receivedAt_idx" ON "StripeEvent"("receivedAt");
CREATE INDEX "Seat_holdId_idx" ON "Seat"("holdId");
CREATE INDEX "Hold_status_createdAt_idx" ON "Hold"("status", "createdAt");
