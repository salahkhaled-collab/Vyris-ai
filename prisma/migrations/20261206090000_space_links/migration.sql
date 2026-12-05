-- ADR 0002 phase 2: connections between cards in a project space (additive).
CREATE TABLE "SpaceLink" (
    "id" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "fromKey" TEXT NOT NULL,
    "toKey" TEXT NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "SpaceLink_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "SpaceLink_projectId_fromKey_toKey_key" ON "SpaceLink"("projectId", "fromKey", "toKey");
CREATE INDEX "SpaceLink_workspaceId_idx" ON "SpaceLink"("workspaceId");

ALTER TABLE "SpaceLink" ADD CONSTRAINT "SpaceLink_workspaceId_fkey" FOREIGN KEY ("workspaceId") REFERENCES "Workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "SpaceLink" ADD CONSTRAINT "SpaceLink_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "Project"("id") ON DELETE CASCADE ON UPDATE CASCADE;
