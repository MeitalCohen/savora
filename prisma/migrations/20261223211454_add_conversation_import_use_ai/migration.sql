-- RedefineTables
PRAGMA defer_foreign_keys=ON;
PRAGMA foreign_keys=OFF;
CREATE TABLE "new_ConversationImport" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "ownerId" TEXT NOT NULL,
    "inputKind" TEXT NOT NULL,
    "useAi" BOOLEAN NOT NULL DEFAULT false,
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
INSERT INTO "new_ConversationImport" ("completedAt", "createdAt", "errorCode", "errorMessage", "extractionJson", "id", "inputKind", "ownerId", "rawTranscript", "sourceUrl", "stage", "status", "transcriptHash", "updatedAt") SELECT "completedAt", "createdAt", "errorCode", "errorMessage", "extractionJson", "id", "inputKind", "ownerId", "rawTranscript", "sourceUrl", "stage", "status", "transcriptHash", "updatedAt" FROM "ConversationImport";
DROP TABLE "ConversationImport";
ALTER TABLE "new_ConversationImport" RENAME TO "ConversationImport";
CREATE INDEX "ConversationImport_ownerId_createdAt_idx" ON "ConversationImport"("ownerId", "createdAt");
CREATE INDEX "ConversationImport_ownerId_status_idx" ON "ConversationImport"("ownerId", "status");
PRAGMA foreign_keys=ON;
PRAGMA defer_foreign_keys=OFF;
