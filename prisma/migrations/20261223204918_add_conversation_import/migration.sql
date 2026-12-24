-- CreateTable
CREATE TABLE "ConversationImport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "inputKind" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "status" TEXT NOT NULL DEFAULT 'QUEUED',
    "stage" TEXT NOT NULL DEFAULT 'READ_SOURCE',
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "rawTranscript" TEXT,
    "transcriptHash" TEXT,
    "extractionJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    "completedAt" DATETIME,
    CONSTRAINT "ConversationImport_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User" ("id") ON DELETE CASCADE ON UPDATE CASCADE
);

-- CreateTable
CREATE TABLE "ConversationCandidate" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "importId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "selectedVersion" INTEGER,
    "recipeId" TEXT,
    "versionsJson" TEXT NOT NULL,
    "proposalsJson" TEXT,
    "warningsJson" TEXT,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" DATETIME NOT NULL,
    CONSTRAINT "ConversationCandidate_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ConversationImport" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "ConversationCandidate_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "ConversationImport_ownerId_createdAt_idx" ON "ConversationImport"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationImport_ownerId_status_idx" ON "ConversationImport"("ownerId", "status");

-- CreateIndex
CREATE INDEX "ConversationCandidate_importId_position_idx" ON "ConversationCandidate"("importId", "position");

-- CreateIndex
CREATE INDEX "ConversationCandidate_recipeId_idx" ON "ConversationCandidate"("recipeId");
