-- Indexes only. The race board reads one show's tickets, charges and events on every poll;
-- without these each read scans every ticket kept from a week of races.
CREATE INDEX "Order_showId_idx" ON "Order"("showId");
CREATE INDEX "Ticket_orderId_idx" ON "Ticket"("orderId");
CREATE INDEX "NaiveTicket_showId_idx" ON "NaiveTicket"("showId");
CREATE INDEX "NaiveTicket_chargeId_idx" ON "NaiveTicket"("chargeId");
CREATE INDEX "StripeEvent_objectId_idx" ON "StripeEvent"("objectId");
CREATE INDEX "StubIntent_showId_idx" ON "StubIntent"("showId");
