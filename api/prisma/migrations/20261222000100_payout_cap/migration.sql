-- A payout the provider keeps refusing stops in failed, which reopens refunds.
ALTER TYPE "MoneyState" ADD VALUE 'failed';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "payoutRefusals" INTEGER NOT NULL DEFAULT 0;
