CREATE TABLE "EmailScanState" (
    "userId" TEXT NOT NULL,
    "scannedAt" TIMESTAMP(3) NOT NULL,
    "newestAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailScanState_pkey" PRIMARY KEY ("userId")
);

CREATE TABLE "EmailScanItem" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "messageId" TEXT NOT NULL,
    "threadId" TEXT NOT NULL,
    "subject" TEXT NOT NULL,
    "fromName" TEXT NOT NULL,
    "fromEmail" TEXT,
    "snippet" TEXT NOT NULL,
    "receivedAt" TIMESTAMP(3) NOT NULL,
    "replyTo" TEXT,
    "replySubject" TEXT,
    "inReplyTo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "EmailScanItem_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "EmailProposal" (
    "id" TEXT NOT NULL,
    "itemId" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "detail" TEXT NOT NULL,
    "dueDate" TIMESTAMP(3),
    "priority" "TaskPriority",
    "projectId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "taskId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "EmailProposal_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "EmailScanState_scannedAt_idx" ON "EmailScanState"("scannedAt");

CREATE INDEX "EmailScanItem_userId_workspaceId_receivedAt_idx" ON "EmailScanItem"("userId", "workspaceId", "receivedAt");

CREATE UNIQUE INDEX "EmailScanItem_userId_provider_messageId_key" ON "EmailScanItem"("userId", "provider", "messageId");

CREATE UNIQUE INDEX "EmailProposal_taskId_key" ON "EmailProposal"("taskId");

CREATE INDEX "EmailProposal_itemId_status_idx" ON "EmailProposal"("itemId", "status");

ALTER TABLE "EmailScanState" ADD CONSTRAINT "EmailScanState_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EmailScanItem" ADD CONSTRAINT "EmailScanItem_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EmailScanItem" ADD CONSTRAINT "EmailScanItem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EmailProposal" ADD CONSTRAINT "EmailProposal_itemId_fkey" FOREIGN KEY ("itemId") REFERENCES "EmailScanItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "EmailProposal" ADD CONSTRAINT "EmailProposal_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "Task"("id") ON DELETE SET NULL ON UPDATE CASCADE;

