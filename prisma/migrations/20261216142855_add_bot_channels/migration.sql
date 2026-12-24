-- CreateTable
CREATE TABLE "BotChat" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "channel" TEXT NOT NULL,
    "externalChatId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "displayName" TEXT,
    "username" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BotChat_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BotLinkCode" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "code" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "expiresAt" DATETIME NOT NULL,
    "usedAt" DATETIME,
    "usedByChatId" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "BotLinkCode_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BotLinkCode_usedByChatId_fkey" FOREIGN KEY ("usedByChatId") REFERENCES "BotChat" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BotImportRequest" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "notifiedAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BotImportRequest_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "BotChat" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "BotImportRequest_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "BotSession" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "chatId" TEXT NOT NULL,
    "stateJson" TEXT NOT NULL,
    "expiresAt" DATETIME,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "BotSession_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "BotChat" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "BotChat_ownerId_idx" ON "BotChat"("ownerId");

-- CreateIndex
CREATE UNIQUE INDEX "BotChat_channel_externalChatId_key" ON "BotChat"("channel", "externalChatId");

-- CreateIndex
CREATE UNIQUE INDEX "BotLinkCode_code_key" ON "BotLinkCode"("code");

-- CreateIndex
CREATE INDEX "BotLinkCode_ownerId_channel_idx" ON "BotLinkCode"("ownerId", "channel");

-- CreateIndex
CREATE INDEX "BotLinkCode_expiresAt_idx" ON "BotLinkCode"("expiresAt");

-- CreateIndex
CREATE INDEX "BotImportRequest_status_createdAt_idx" ON "BotImportRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BotImportRequest_chatId_idx" ON "BotImportRequest"("chatId");

-- CreateIndex
CREATE INDEX "BotImportRequest_jobId_idx" ON "BotImportRequest"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "BotSession_chatId_key" ON "BotSession"("chatId");
