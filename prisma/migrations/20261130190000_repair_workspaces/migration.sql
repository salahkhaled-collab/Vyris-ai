-- Repair pass for ADR 0001, safe to run any number of times.
-- The first backfill ran during the build while the previous version was still
-- serving. Anything the old code wrote in those seconds (a new record, a new
-- user, an accepted invite) could miss a workspace. This repeats the backfill
-- (which only touches rows that still need it) and then sends anyone who
-- accepted an invite in that window to the team they joined, as the old code did.


-- 1. Every existing Team becomes a WORK workspace. It counts as a team
--    workspace when it has more than one member or a member chose "team";
--    a team of one that went back to "personal" stays personal.
INSERT INTO "Workspace" ("id", "name", "mode", "isTeam", "teamId", "createdAt", "updatedAt")
SELECT
  'ws_' || replace(gen_random_uuid()::text, '-', ''),
  t."name",
  'WORK',
  (
    (SELECT count(*) FROM "User" u WHERE u."teamId" = t."id") > 1
    OR EXISTS (SELECT 1 FROM "User" u WHERE u."teamId" = t."id" AND u."workspaceType" = 'TEAM')
  ),
  t."id",
  t."createdAt",
  CURRENT_TIMESTAMP
FROM "Team" t
WHERE NOT EXISTS (SELECT 1 FROM "Workspace" w WHERE w."teamId" = t."id");

-- 2. Team members join their team's workspace. Admins stay admins.
INSERT INTO "WorkspaceMember" ("workspaceId", "userId", "role", "joinedAt")
SELECT w."id", u."id",
  CASE WHEN u."accessLevel" = 'ADMIN' THEN 'ADMIN'::"WorkspaceRole" ELSE 'MEMBER'::"WorkspaceRole" END,
  u."createdAt"
FROM "User" u
JOIN "Workspace" w ON w."teamId" = u."teamId"
ON CONFLICT ("workspaceId", "userId") DO NOTHING;

-- 3. Each team workspace gets one OWNER: the earliest admin, or else the
--    earliest member.
UPDATE "WorkspaceMember" m
SET "role" = 'OWNER'
FROM (
  SELECT DISTINCT ON (wm."workspaceId") wm."workspaceId", wm."userId"
  FROM "WorkspaceMember" wm
  JOIN "User" u ON u."id" = wm."userId"
  ORDER BY wm."workspaceId", (wm."role" = 'ADMIN') DESC, u."createdAt" ASC, u."id" ASC
) first
WHERE m."workspaceId" = first."workspaceId"
  AND m."userId" = first."userId"
  AND NOT EXISTS (
    SELECT 1 FROM "WorkspaceMember" o WHERE o."workspaceId" = m."workspaceId" AND o."role" = 'OWNER'
  );

-- 4. Users without a team get a personal workspace (with its own hidden Team
--    row, which every workspace needs). Their User.teamId stays NULL, so
--    nothing about them changes.
DROP TABLE IF EXISTS "_ws_personal";
CREATE TEMP TABLE "_ws_personal" AS
SELECT u."id" AS "userId",
       'tm_' || replace(gen_random_uuid()::text, '-', '') AS "teamId",
       'ws_' || replace(gen_random_uuid()::text, '-', '') AS "workspaceId",
       COALESCE(NULLIF(btrim(u."name"), '') || '''s workspace', 'My workspace') AS "name",
       u."createdAt"
FROM "User" u
WHERE u."teamId" IS NULL
  AND NOT EXISTS (SELECT 1 FROM "WorkspaceMember" m WHERE m."userId" = u."id");

INSERT INTO "Team" ("id", "name", "createdAt")
SELECT "teamId", "name", "createdAt" FROM "_ws_personal";

INSERT INTO "Workspace" ("id", "name", "mode", "isTeam", "teamId", "createdAt", "updatedAt")
SELECT "workspaceId", "name", 'WORK', false, "teamId", "createdAt", CURRENT_TIMESTAMP FROM "_ws_personal";

INSERT INTO "WorkspaceMember" ("workspaceId", "userId", "role", "joinedAt")
SELECT "workspaceId", "userId", 'OWNER', "createdAt" FROM "_ws_personal";

DROP TABLE "_ws_personal";

-- 5. Everyone opens in the workspace that holds what they see today.
UPDATE "User" u
SET "activeWorkspaceId" = (
  SELECT m."workspaceId" FROM "WorkspaceMember" m
  JOIN "Workspace" w ON w."id" = m."workspaceId"
  WHERE m."userId" = u."id"
  ORDER BY (w."teamId" = u."teamId") DESC NULLS LAST, m."joinedAt" ASC
  LIMIT 1
)
WHERE u."activeWorkspaceId" IS NULL;

-- 6. Records move into a workspace: the workspace of their team when shared,
--    otherwise the owner's active workspace (which, right after steps 1-5, is
--    the one holding everything the owner sees today).
UPDATE "Project" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

UPDATE "Decision" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

UPDATE "Objective" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

UPDATE "StrategicBet" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

UPDATE "Risk" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

UPDATE "Contact" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

UPDATE "Document" r SET "workspaceId" = COALESCE(
  (SELECT w."id" FROM "Workspace" w WHERE w."teamId" = r."teamId"),
  (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId"))
WHERE r."workspaceId" IS NULL;

-- Owner-only records follow their owner.
UPDATE "AutomationRule" r SET "workspaceId" = (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId")
WHERE r."workspaceId" IS NULL;

UPDATE "Commitment" r SET "workspaceId" = (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId")
WHERE r."workspaceId" IS NULL;

UPDATE "AiConversation" r SET "workspaceId" = (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."ownerId")
WHERE r."workspaceId" IS NULL;

UPDATE "Memory" r SET "workspaceId" = (SELECT u."activeWorkspaceId" FROM "User" u WHERE u."id" = r."userId")
WHERE r."workspaceId" IS NULL;

-- 7. Someone who accepted an invite under the old code has User.teamId set to
--    the team but was opened in their personal workspace by the backfill.
--    (Step 2 above already gave them the membership.) Open the team for them.
UPDATE "User" u
SET "activeWorkspaceId" = w."id"
FROM "Workspace" w
WHERE w."teamId" = u."teamId"
  AND w."isTeam" = true
  AND EXISTS (SELECT 1 FROM "WorkspaceMember" m WHERE m."workspaceId" = w."id" AND m."userId" = u."id")
  AND u."activeWorkspaceId" IS DISTINCT FROM w."id"
  AND NOT EXISTS (
    SELECT 1 FROM "Workspace" a WHERE a."id" = u."activeWorkspaceId" AND a."teamId" = u."teamId"
  );
