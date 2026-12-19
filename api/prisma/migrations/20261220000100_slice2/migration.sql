-- CreateEnum
CREATE TYPE "Role" AS ENUM ('owner', 'manager', 'box_office', 'door');

-- CreateEnum
CREATE TYPE "MoneyState" AS ENUM ('none', 'sending', 'done');

-- DropIndex
DROP INDEX "Ticket_seatId_key";

-- AlterTable
ALTER TABLE "Workspace" ADD COLUMN     "accountStatus" TEXT NOT NULL DEFAULT 'none',
ADD COLUMN     "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
ADD COLUMN     "createdIpHash" TEXT,
ADD COLUMN     "purgedAt" TIMESTAMP(3),
ADD COLUMN     "stripeAccountId" TEXT;

-- AlterTable
ALTER TABLE "Show" ADD COLUMN     "payoutAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "paidOutAt" TIMESTAMP(3),
ADD COLUMN     "payoutState" "MoneyState" NOT NULL DEFAULT 'none',
ADD COLUMN     "refundId" TEXT,
ADD COLUMN     "refundState" "MoneyState" NOT NULL DEFAULT 'none',
ADD COLUMN     "refundedAt" TIMESTAMP(3),
ADD COLUMN     "transferId" TEXT;

-- AlterTable
ALTER TABLE "Ticket" ADD COLUMN     "revokedAt" TIMESTAMP(3);

-- CreateTable
CREATE TABLE "Member" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Member_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Invite" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "usedAt" TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invite_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT,
    "actor" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ReconRun" (
    "id" TEXT NOT NULL,
    "startedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMP(3),
    "since" TIMESTAMP(3) NOT NULL,
    "matched" INTEGER NOT NULL,
    "missingInLedger" INTEGER NOT NULL,
    "missingInStripe" INTEGER NOT NULL,
    "mismatched" INTEGER NOT NULL,
    "healed" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "ok" BOOLEAN NOT NULL,

    CONSTRAINT "ReconRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Member_workspaceId_idx" ON "Member"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Invite_tokenHash_key" ON "Invite"("tokenHash");

-- CreateIndex
CREATE INDEX "Invite_workspaceId_idx" ON "Invite"("workspaceId");

-- CreateIndex
CREATE INDEX "AuditLog_workspaceId_at_idx" ON "AuditLog"("workspaceId", "at");

-- CreateIndex
CREATE UNIQUE INDEX "Workspace_stripeAccountId_key" ON "Workspace"("stripeAccountId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_refundId_key" ON "Order"("refundId");

-- CreateIndex
CREATE UNIQUE INDEX "Order_transferId_key" ON "Order"("transferId");

-- CreateIndex
CREATE INDEX "Order_payoutState_showId_idx" ON "Order"("payoutState", "showId");

-- CreateIndex
CREATE INDEX "Ticket_seatId_idx" ON "Ticket"("seatId");

-- AddForeignKey
ALTER TABLE "Member" ADD CONSTRAINT "Member_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Invite" ADD CONSTRAINT "Invite_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Prisma cannot express a partial unique index. Only live tickets hold a seat, so a
-- refunded (revoked) ticket does not block selling the seat again.
CREATE UNIQUE INDEX "Ticket_seatId_live_key" ON "Ticket"("seatId") WHERE "revokedAt" IS NULL;
