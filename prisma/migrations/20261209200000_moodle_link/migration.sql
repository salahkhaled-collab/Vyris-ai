-- AlterTable
ALTER TABLE "Assignment" ADD COLUMN     "externalId" TEXT;

-- CreateTable
CREATE TABLE "MoodleLink" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "lastSyncAt" TIMESTAMP(3),
    "lastError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MoodleLink_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "MoodleLink_userId_workspaceId_key" ON "MoodleLink"("userId", "workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "Assignment_userId_workspaceId_externalId_key" ON "Assignment"("userId", "workspaceId", "externalId");

-- AddForeignKey
ALTER TABLE "MoodleLink" ADD CONSTRAINT "MoodleLink_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MoodleLink" ADD CONSTRAINT "MoodleLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

