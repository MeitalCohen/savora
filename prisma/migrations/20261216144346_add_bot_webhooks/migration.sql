-- CreateTable
CREATE TABLE "BotWebhookSubscription" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "url" TEXT NOT NULL,
    "secret" TEXT NOT NULL,
    "description" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL
);

-- CreateTable
CREATE TABLE "BotWebhookDelivery" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "subscriptionId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveredAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BotWebhookDelivery_subscriptionId_fkey" FOREIGN KEY ("subscriptionId") REFERENCES "BotWebhookSubscription" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BotWebhookDelivery_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE UNIQUE INDEX "BotWebhookSubscription_url_key" ON "BotWebhookSubscription"("url");

-- CreateIndex
CREATE INDEX "BotWebhookDelivery_status_nextAttemptAt_idx" ON "BotWebhookDelivery"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "BotWebhookDelivery_jobId_idx" ON "BotWebhookDelivery"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "BotWebhookDelivery_jobId_subscriptionId_key" ON "BotWebhookDelivery"("jobId", "subscriptionId");
