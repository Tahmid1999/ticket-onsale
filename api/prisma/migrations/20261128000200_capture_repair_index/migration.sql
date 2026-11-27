-- Index only. The sweeper looks for orders still authorized a minute after the sale on
-- every tick, to re-queue their capture.
CREATE INDEX "Order_payment_createdAt_idx" ON "Order"("payment", "createdAt");
