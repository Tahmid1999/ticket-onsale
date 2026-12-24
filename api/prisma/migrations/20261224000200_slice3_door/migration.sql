-- CreateEnum
CREATE TYPE "ScanResult" AS ENUM ('admitted', 'duplicate', 'revoked', 'wrong_door', 'other_show', 'forged');

-- CreateTable
CREATE TABLE "DoorCode" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "showId" TEXT NOT NULL,
    "codeHash" TEXT NOT NULL,
    "createdBy" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "DoorCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoorDevice" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "showId" TEXT NOT NULL,
    "door" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3),
    "clockOffsetMs" BIGINT,
    "pending" INTEGER NOT NULL DEFAULT 0,
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "DoorDevice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "DoorScan" (
    "id" TEXT NOT NULL,
    "deviceId" TEXT NOT NULL,
    "seq" INTEGER NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "showId" TEXT NOT NULL,
    "ticketId" TEXT,
    "door" INTEGER NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL,
    "correctedAt" TIMESTAMP(3) NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "result" "ScanResult" NOT NULL,
    "override" BOOLEAN NOT NULL,
    "duplicateOf" TEXT,
    "revokedFlag" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "DoorScan_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "DoorCode_codeHash_key" ON "DoorCode"("codeHash");

-- CreateIndex
CREATE INDEX "DoorCode_workspaceId_idx" ON "DoorCode"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "DoorDevice_tokenHash_key" ON "DoorDevice"("tokenHash");

-- CreateIndex
CREATE INDEX "DoorDevice_workspaceId_idx" ON "DoorDevice"("workspaceId");

-- CreateIndex
CREATE INDEX "DoorDevice_showId_idx" ON "DoorDevice"("showId");

-- CreateIndex
CREATE INDEX "DoorScan_ticketId_idx" ON "DoorScan"("ticketId");

-- CreateIndex
CREATE INDEX "DoorScan_showId_door_idx" ON "DoorScan"("showId", "door");

-- CreateIndex
CREATE INDEX "DoorScan_workspaceId_idx" ON "DoorScan"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "DoorScan_deviceId_seq_key" ON "DoorScan"("deviceId", "seq");

-- AddForeignKey
ALTER TABLE "DoorCode" ADD CONSTRAINT "DoorCode_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorCode" ADD CONSTRAINT "DoorCode_showId_fkey" FOREIGN KEY ("showId") REFERENCES "Show"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorDevice" ADD CONSTRAINT "DoorDevice_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorDevice" ADD CONSTRAINT "DoorDevice_showId_fkey" FOREIGN KEY ("showId") REFERENCES "Show"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorScan" ADD CONSTRAINT "DoorScan_deviceId_fkey" FOREIGN KEY ("deviceId") REFERENCES "DoorDevice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorScan" ADD CONSTRAINT "DoorScan_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorScan" ADD CONSTRAINT "DoorScan_showId_fkey" FOREIGN KEY ("showId") REFERENCES "Show"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "DoorScan" ADD CONSTRAINT "DoorScan_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "Ticket"("id") ON DELETE SET NULL ON UPDATE CASCADE;

