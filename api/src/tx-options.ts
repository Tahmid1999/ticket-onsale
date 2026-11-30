// Prisma gives an interactive transaction 2 s (maxWait) to get a pooled connection and 5 s
// to finish. In a big race every hold on a show queues behind one seatVersion row lock while
// holding a connection, so more transactions than the pool has connections wait in line and
// the later ones threw P2028 even though the work was healthy, only slow. Waiting longer for
// a connection turns that into latency; the longer timeout covers a lock queue that is
// still draining once the transaction has its connection.
export const TX_OPTIONS = { maxWait: 5_000, timeout: 10_000 } as const;
