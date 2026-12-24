/*
  Warnings:

  - You are about to drop the `BotWebhookDelivery` table. If the table is not empty, all the data it contains will be lost.
  - You are about to drop the `BotWebhookSubscription` table. If the table is not empty, all the data it contains will be lost.

*/
-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "BotWebhookDelivery";
PRAGMA foreign_keys=on;

-- DropTable
PRAGMA foreign_keys=off;
DROP TABLE "BotWebhookSubscription";
PRAGMA foreign_keys=on;

-- CreateTable
CREATE TABLE "BotImportEvent" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "jobId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BotImportEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BotImportEvent_jobId_key" ON "BotImportEvent"("jobId");

-- CreateIndex
CREATE INDEX "BotImportEvent_status_nextAttemptAt_idx" ON "BotImportEvent"("status", "nextAttemptAt");
