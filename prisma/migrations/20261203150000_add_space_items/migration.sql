-- CreateEnum
CREATE TYPE "SpaceItemKind" AS ENUM ('TASK', 'FILE');

-- CreateTable
CREATE TABLE "SpaceItem" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "kind" "SpaceItemKind" NOT NULL,
    "refId" TEXT NOT NULL,
    "x" DOUBLE PRECISION NOT NULL,
    "y" DOUBLE PRECISION NOT NULL,
    "updatedById" TEXT,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "SpaceItem_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "SpaceItem_workspaceId_idx" ON "SpaceItem"("workspaceId");

-- CreateIndex
CREATE UNIQUE INDEX "SpaceItem_projectId_kind_refId_key" ON "SpaceItem"("projectId", "kind", "refId");

-- AddForeignKey
ALTER TABLE "SpaceItem" ADD CONSTRAINT "SpaceItem_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SpaceItem" ADD CONSTRAINT "SpaceItem_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;

