-- One row about one show, read from the database and never from what k6 saw.
-- psql -v show=<showId> -f load/check.sql
WITH live AS (
  SELECT t."seatId", o."holdId"
  FROM "Ticket" t JOIN "Order" o ON o.id = t."orderId"
  WHERE o."showId" = :'show' AND t."revokedAt" IS NULL
)
SELECT
  (SELECT count(*) FROM "Seat" WHERE "showId" = :'show' AND status = 'sold') AS seats_sold,
  -- Order lines too: the ticket index already forbids two live tickets on a seat.
  (SELECT count(*) FROM (
     SELECT l."seatId" FROM "OrderLine" l JOIN "Order" o ON o.id = l."orderId"
     WHERE o."showId" = :'show' AND o."refundState" = 'none' AND o.payment <> 'capture_failed'
     GROUP BY l."seatId" HAVING count(*) > 1) d) AS sold_twice,
  (SELECT count(*) FROM "StubIntent" i JOIN "Hold" h ON h.id = i."holdId"
   WHERE i."showId" = :'show' AND i.status = 'succeeded'
     AND cardinality(h."seatIds") > (SELECT count(*) FROM live WHERE live."holdId" = h.id)) AS paid_no_ticket,
  (SELECT count(*) FROM "Seat" s WHERE s."showId" = :'show' AND s.status = 'sold'
     AND NOT EXISTS (SELECT 1 FROM live WHERE live."seatId" = s.id)) AS sold_no_ticket,
  (SELECT COALESCE(sum("amountCents"), 0) FROM "LedgerEntry") AS ledger_sum,
  -- Not a fault by itself, but the numbers above are not final while this is above zero.
  (SELECT count(*) FROM "Hold" WHERE "showId" = :'show' AND status = 'paying')
  + (SELECT count(*) FROM "Order" WHERE "showId" = :'show' AND payment = 'authorized') AS in_flight
