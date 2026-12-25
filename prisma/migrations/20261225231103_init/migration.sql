-- CreateEnum
CREATE TYPE "ActivityAction" AS ENUM ('LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'RECIPE_CREATED', 'RECIPE_UPDATED', 'RECIPE_APPROVED', 'RECIPE_TRASHED', 'RECIPE_RESTORED', 'RECIPE_PURGED', 'RECIPE_COOKED', 'IMPORT_SUBMITTED', 'IMPORT_COMPLETED', 'IMPORT_FAILED', 'SHOPPING_LIST_CREATED', 'SHOPPING_LIST_RENAMED', 'SHOPPING_LIST_DELETED', 'SHOPPING_LIST_CLEARED', 'SHOPPING_ITEMS_ADDED', 'SHOPPING_ITEM_ADDED', 'SHOPPING_ITEM_CHECKED', 'SHOPPING_ITEM_UNCHECKED', 'SHOPPING_ITEM_REMOVED', 'SHOPPING_CHECKED_CLEARED', 'TELEGRAM_LINKED', 'TELEGRAM_DISCONNECTED', 'MCP_TOKEN_CREATED', 'MCP_TOKEN_REVOKED', 'MCP_OAUTH_AUTHORIZED', 'MCP_OAUTH_REVOKED', 'USER_ENABLED', 'USER_DISABLED', 'USER_PASSWORD_RESET', 'USER_DELETED', 'USER_SIGNED_UP', 'USER_PROFILE_UPDATED', 'USER_EMAIL_CHANGED', 'USER_PASSWORD_CHANGED', 'ISSUE_REPORTED', 'ISSUE_STATUS_UPDATED', 'ISSUE_REPLIED', 'CATEGORY_CREATED', 'CATEGORY_RENAMED', 'CATEGORY_DELETED', 'CATEGORY_SHARED', 'CATEGORY_UNSHARED');

-- CreateEnum
CREATE TYPE "RecipeStatus" AS ENUM ('DRAFT', 'NEEDS_REVIEW', 'READY', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "Difficulty" AS ENUM ('EASY', 'MEDIUM', 'HARD');

-- CreateEnum
CREATE TYPE "FieldConfidence" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "SourceType" AS ENUM ('POST', 'COMMENT', 'RECIPE_WEBPAGE', 'MANUAL', 'VIDEO', 'OTHER', 'AI_CHAT');

-- CreateEnum
CREATE TYPE "AccessStatus" AS ENUM ('SUCCESS', 'PARTIAL', 'BLOCKED', 'UNSUPPORTED');

-- CreateEnum
CREATE TYPE "InputChannel" AS ENUM ('TELEGRAM', 'WEBSITE', 'MANUAL', 'BOT', 'OTHER');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('QUEUED', 'RUNNING', 'COMPLETED', 'FAILED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "ImportStage" AS ENUM ('VALIDATE_URL', 'FETCH_SOURCE', 'DISCOVER_LINKS', 'EXTRACT', 'FETCH_COMMENTS', 'MERGE', 'SAVE_DRAFT', 'NOTIFY', 'DONE');

-- CreateEnum
CREATE TYPE "CookingOutcome" AS ENUM ('SUCCESSFUL', 'UNSUCCESSFUL', 'MIXED', 'NOT_RATED');

-- CreateEnum
CREATE TYPE "BotImportRequestStatus" AS ENUM ('PENDING', 'SENDING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "BotImportEventStatus" AS ENUM ('PENDING', 'SENDING', 'PUBLISHED', 'FAILED');

-- CreateEnum
CREATE TYPE "ConversationInputKind" AS ENUM ('PASTE', 'SHARE_LINK');

-- CreateEnum
CREATE TYPE "ConversationImportStatus" AS ENUM ('QUEUED', 'RUNNING', 'READY', 'FAILED', 'BLOCKED');

-- CreateEnum
CREATE TYPE "ConversationImportStage" AS ENUM ('READ_SOURCE', 'SEGMENT_RECIPES', 'EXTRACT_LOCAL', 'EXTRACT_AI', 'BUILD_CANDIDATES', 'DONE');

-- CreateEnum
CREATE TYPE "ConversationCandidateStatus" AS ENUM ('PENDING', 'SAVED', 'DISCARDED');

-- CreateEnum
CREATE TYPE "IssueReportCategory" AS ENUM ('BUG', 'CONTENT', 'SUGGESTION', 'OTHER');

-- CreateEnum
CREATE TYPE "IssueReportStatus" AS ENUM ('OPEN', 'IN_PROGRESS', 'RESOLVED');

-- CreateEnum
CREATE TYPE "IssueReportAuthorRole" AS ENUM ('USER', 'ADMIN');

-- CreateTable
CREATE TABLE "User" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "displayName" TEXT NOT NULL,
    "avatar" TEXT,
    "passwordHash" TEXT NOT NULL,
    "isAdmin" BOOLEAN NOT NULL DEFAULT false,
    "disabledAt" TIMESTAMP(3),
    "sessionVersion" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ActivityLog" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" "ActivityAction" NOT NULL,
    "targetType" TEXT,
    "targetId" TEXT,
    "targetLabel" TEXT,
    "metadataJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Recipe" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT,
    "language" TEXT NOT NULL DEFAULT 'he',
    "status" "RecipeStatus" NOT NULL DEFAULT 'DRAFT',
    "prepTimeMinutes" INTEGER,
    "cookTimeMinutes" INTEGER,
    "totalTimeMinutes" INTEGER,
    "servings" DECIMAL(65,30),
    "servingsText" TEXT,
    "difficulty" "Difficulty",
    "notes" TEXT,
    "isFavorite" BOOLEAN NOT NULL DEFAULT false,
    "deletedAt" TIMESTAMP(3),
    "categoryId" TEXT,
    "extractionJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Recipe_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeCategory" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "parentId" TEXT,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecipeCategory_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CategoryShare" (
    "id" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "includeSubfolders" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CategoryShare_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Ingredient" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(65,30),
    "unit" TEXT,
    "originalQuantityText" TEXT,
    "notes" TEXT,
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "confidence" "FieldConfidence",

    CONSTRAINT "Ingredient_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "InstructionStep" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "text" TEXT NOT NULL,
    "durationMinutes" INTEGER,
    "temperatureValue" DECIMAL(65,30),
    "temperatureUnit" TEXT,
    "notes" TEXT,

    CONSTRAINT "InstructionStep_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "RecipeSource" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "platform" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "sourceType" "SourceType" NOT NULL,
    "externalId" TEXT,
    "accessStatus" "AccessStatus" NOT NULL,
    "retrievedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sourceTitle" TEXT,
    "sourceAuthor" TEXT,
    "contentFingerprint" TEXT,

    CONSTRAINT "RecipeSource_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ImportJob" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "submittedUrl" TEXT NOT NULL,
    "inputChannel" "InputChannel" NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'QUEUED',
    "stage" "ImportStage" NOT NULL DEFAULT 'VALIDATE_URL',
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "recipeId" TEXT,
    "extractionJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ImportJob_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CookingAttempt" (
    "id" TEXT NOT NULL,
    "recipeId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "cookedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "outcome" "CookingOutcome" NOT NULL DEFAULT 'NOT_RATED',
    "rating" INTEGER,
    "notes" TEXT,
    "changesMade" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CookingAttempt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingList" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingList_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ShoppingListItem" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "listId" TEXT NOT NULL,
    "recipeId" TEXT,
    "recipeTitle" TEXT,
    "position" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "quantity" DECIMAL(65,30),
    "unit" TEXT,
    "originalQuantityText" TEXT,
    "notes" TEXT,
    "isOptional" BOOLEAN NOT NULL DEFAULT false,
    "isChecked" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ShoppingListItem_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotChat" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "externalChatId" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "displayName" TEXT,
    "username" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotChat_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotLinkCode" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "usedAt" TIMESTAMP(3),
    "usedByChatId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotLinkCode_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "McpToken" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "tokenPrefix" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt" TIMESTAMP(3),

    CONSTRAINT "McpToken_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotImportRequest" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" "BotImportRequestStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "notifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotImportRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotSession" (
    "id" TEXT NOT NULL,
    "chatId" TEXT NOT NULL,
    "stateJson" TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "BotImportEvent" (
    "id" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "status" "BotImportEventStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "BotImportEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationImport" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "inputKind" "ConversationInputKind" NOT NULL,
    "useAi" BOOLEAN NOT NULL DEFAULT false,
    "sourceUrl" TEXT,
    "status" "ConversationImportStatus" NOT NULL DEFAULT 'QUEUED',
    "stage" "ConversationImportStage" NOT NULL DEFAULT 'READ_SOURCE',
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "rawTranscript" TEXT,
    "transcriptHash" TEXT,
    "extractionJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ConversationImport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AiUsageEvent" (
    "id" TEXT NOT NULL,
    "ownerId" TEXT NOT NULL,
    "importId" TEXT,
    "kind" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'SUCCESS',
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "totalTokens" INTEGER,
    "cacheHitTokens" INTEGER,
    "cacheMissTokens" INTEGER,
    "estimatedCostUsd" DOUBLE PRECISION,
    "durationMs" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AiUsageEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueReport" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "category" "IssueReportCategory" NOT NULL DEFAULT 'OTHER',
    "subject" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "source" TEXT NOT NULL DEFAULT 'MANUAL',
    "pageUrl" TEXT,
    "errorCode" TEXT,
    "errorMessage" TEXT,
    "userAgent" TEXT,
    "status" "IssueReportStatus" NOT NULL DEFAULT 'OPEN',
    "adminNote" TEXT,
    "resolvedAt" TIMESTAMP(3),
    "resolvedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "IssueReport_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "IssueReportMessage" (
    "id" TEXT NOT NULL,
    "reportId" TEXT NOT NULL,
    "authorId" TEXT,
    "authorRole" "IssueReportAuthorRole" NOT NULL,
    "body" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IssueReportMessage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ConversationCandidate" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "position" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ConversationCandidateStatus" NOT NULL DEFAULT 'PENDING',
    "selectedVersion" INTEGER,
    "recipeId" TEXT,
    "versionsJson" TEXT NOT NULL,
    "proposalsJson" TEXT,
    "warningsJson" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ConversationCandidate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "User_email_key" ON "User"("email");

-- CreateIndex
CREATE INDEX "ActivityLog_createdAt_idx" ON "ActivityLog"("createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_userId_createdAt_idx" ON "ActivityLog"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "ActivityLog_action_createdAt_idx" ON "ActivityLog"("action", "createdAt");

-- CreateIndex
CREATE INDEX "Recipe_ownerId_updatedAt_idx" ON "Recipe"("ownerId", "updatedAt");

-- CreateIndex
CREATE INDEX "Recipe_ownerId_status_idx" ON "Recipe"("ownerId", "status");

-- CreateIndex
CREATE INDEX "Recipe_ownerId_isFavorite_idx" ON "Recipe"("ownerId", "isFavorite");

-- CreateIndex
CREATE INDEX "Recipe_ownerId_deletedAt_idx" ON "Recipe"("ownerId", "deletedAt");

-- CreateIndex
CREATE INDEX "Recipe_ownerId_categoryId_idx" ON "Recipe"("ownerId", "categoryId");

-- CreateIndex
CREATE INDEX "Recipe_categoryId_idx" ON "Recipe"("categoryId");

-- CreateIndex
CREATE INDEX "Recipe_deletedAt_idx" ON "Recipe"("deletedAt");

-- CreateIndex
CREATE INDEX "RecipeCategory_ownerId_idx" ON "RecipeCategory"("ownerId");

-- CreateIndex
CREATE INDEX "RecipeCategory_ownerId_parentId_idx" ON "RecipeCategory"("ownerId", "parentId");

-- CreateIndex
CREATE UNIQUE INDEX "RecipeCategory_ownerId_name_key" ON "RecipeCategory"("ownerId", "name");

-- CreateIndex
CREATE INDEX "CategoryShare_userId_idx" ON "CategoryShare"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "CategoryShare_categoryId_userId_key" ON "CategoryShare"("categoryId", "userId");

-- CreateIndex
CREATE INDEX "Ingredient_recipeId_position_idx" ON "Ingredient"("recipeId", "position");

-- CreateIndex
CREATE INDEX "InstructionStep_recipeId_position_idx" ON "InstructionStep"("recipeId", "position");

-- CreateIndex
CREATE INDEX "RecipeSource_recipeId_idx" ON "RecipeSource"("recipeId");

-- CreateIndex
CREATE INDEX "RecipeSource_sourceUrl_idx" ON "RecipeSource"("sourceUrl");

-- CreateIndex
CREATE INDEX "ImportJob_ownerId_status_idx" ON "ImportJob"("ownerId", "status");

-- CreateIndex
CREATE INDEX "ImportJob_submittedUrl_idx" ON "ImportJob"("submittedUrl");

-- CreateIndex
CREATE INDEX "CookingAttempt_recipeId_cookedAt_idx" ON "CookingAttempt"("recipeId", "cookedAt");

-- CreateIndex
CREATE INDEX "ShoppingList_ownerId_createdAt_idx" ON "ShoppingList"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "ShoppingListItem_listId_position_idx" ON "ShoppingListItem"("listId", "position");

-- CreateIndex
CREATE INDEX "ShoppingListItem_ownerId_isChecked_idx" ON "ShoppingListItem"("ownerId", "isChecked");

-- CreateIndex
CREATE INDEX "ShoppingListItem_recipeId_idx" ON "ShoppingListItem"("recipeId");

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
CREATE UNIQUE INDEX "McpToken_tokenHash_key" ON "McpToken"("tokenHash");

-- CreateIndex
CREATE INDEX "McpToken_ownerId_idx" ON "McpToken"("ownerId");

-- CreateIndex
CREATE INDEX "McpToken_ownerId_revokedAt_idx" ON "McpToken"("ownerId", "revokedAt");

-- CreateIndex
CREATE INDEX "BotImportRequest_status_createdAt_idx" ON "BotImportRequest"("status", "createdAt");

-- CreateIndex
CREATE INDEX "BotImportRequest_chatId_idx" ON "BotImportRequest"("chatId");

-- CreateIndex
CREATE INDEX "BotImportRequest_jobId_idx" ON "BotImportRequest"("jobId");

-- CreateIndex
CREATE UNIQUE INDEX "BotSession_chatId_key" ON "BotSession"("chatId");

-- CreateIndex
CREATE UNIQUE INDEX "BotImportEvent_jobId_key" ON "BotImportEvent"("jobId");

-- CreateIndex
CREATE INDEX "BotImportEvent_status_nextAttemptAt_idx" ON "BotImportEvent"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "ConversationImport_ownerId_createdAt_idx" ON "ConversationImport"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationImport_ownerId_status_idx" ON "ConversationImport"("ownerId", "status");

-- CreateIndex
CREATE INDEX "AiUsageEvent_ownerId_createdAt_idx" ON "AiUsageEvent"("ownerId", "createdAt");

-- CreateIndex
CREATE INDEX "AiUsageEvent_createdAt_idx" ON "AiUsageEvent"("createdAt");

-- CreateIndex
CREATE INDEX "AiUsageEvent_importId_idx" ON "AiUsageEvent"("importId");

-- CreateIndex
CREATE INDEX "IssueReport_status_createdAt_idx" ON "IssueReport"("status", "createdAt");

-- CreateIndex
CREATE INDEX "IssueReport_createdAt_idx" ON "IssueReport"("createdAt");

-- CreateIndex
CREATE INDEX "IssueReport_userId_createdAt_idx" ON "IssueReport"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "IssueReportMessage_reportId_createdAt_idx" ON "IssueReportMessage"("reportId", "createdAt");

-- CreateIndex
CREATE INDEX "ConversationCandidate_importId_position_idx" ON "ConversationCandidate"("importId", "position");

-- CreateIndex
CREATE INDEX "ConversationCandidate_recipeId_idx" ON "ConversationCandidate"("recipeId");

-- AddForeignKey
ALTER TABLE "ActivityLog" ADD CONSTRAINT "ActivityLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Recipe" ADD CONSTRAINT "Recipe_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RecipeCategory"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeCategory" ADD CONSTRAINT "RecipeCategory_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeCategory" ADD CONSTRAINT "RecipeCategory_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "RecipeCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryShare" ADD CONSTRAINT "CategoryShare_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "RecipeCategory"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CategoryShare" ADD CONSTRAINT "CategoryShare_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Ingredient" ADD CONSTRAINT "Ingredient_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "InstructionStep" ADD CONSTRAINT "InstructionStep_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RecipeSource" ADD CONSTRAINT "RecipeSource_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ImportJob" ADD CONSTRAINT "ImportJob_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CookingAttempt" ADD CONSTRAINT "CookingAttempt_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CookingAttempt" ADD CONSTRAINT "CookingAttempt_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingList" ADD CONSTRAINT "ShoppingList_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_listId_fkey" FOREIGN KEY ("listId") REFERENCES "ShoppingList"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ShoppingListItem" ADD CONSTRAINT "ShoppingListItem_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotChat" ADD CONSTRAINT "BotChat_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotLinkCode" ADD CONSTRAINT "BotLinkCode_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotLinkCode" ADD CONSTRAINT "BotLinkCode_usedByChatId_fkey" FOREIGN KEY ("usedByChatId") REFERENCES "BotChat"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "McpToken" ADD CONSTRAINT "McpToken_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotImportRequest" ADD CONSTRAINT "BotImportRequest_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "BotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotImportRequest" ADD CONSTRAINT "BotImportRequest_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotSession" ADD CONSTRAINT "BotSession_chatId_fkey" FOREIGN KEY ("chatId") REFERENCES "BotChat"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "BotImportEvent" ADD CONSTRAINT "BotImportEvent_jobId_fkey" FOREIGN KEY ("jobId") REFERENCES "ImportJob"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationImport" ADD CONSTRAINT "ConversationImport_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageEvent" ADD CONSTRAINT "AiUsageEvent_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AiUsageEvent" ADD CONSTRAINT "AiUsageEvent_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ConversationImport"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReport" ADD CONSTRAINT "IssueReport_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReport" ADD CONSTRAINT "IssueReport_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReportMessage" ADD CONSTRAINT "IssueReportMessage_reportId_fkey" FOREIGN KEY ("reportId") REFERENCES "IssueReport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "IssueReportMessage" ADD CONSTRAINT "IssueReportMessage_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationCandidate" ADD CONSTRAINT "ConversationCandidate_importId_fkey" FOREIGN KEY ("importId") REFERENCES "ConversationImport"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ConversationCandidate" ADD CONSTRAINT "ConversationCandidate_recipeId_fkey" FOREIGN KEY ("recipeId") REFERENCES "Recipe"("id") ON DELETE SET NULL ON UPDATE CASCADE;
