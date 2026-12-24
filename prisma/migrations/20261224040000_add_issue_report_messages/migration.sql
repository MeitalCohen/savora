-- CreateTable
CREATE TABLE "IssueReportMessage" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "reportId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorRole" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "IssueReportMessage_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "IssueReport" ("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "IssueReportMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User" ("id") ON DELETE SET NULL ON UPDATE CASCADE
);

-- CreateIndex
CREATE INDEX "IssueReportMessage_reportId_createdAt_idx" ON "IssueReportMessage"("reportId", "createdAt");
