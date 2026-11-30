# ADR 0001: Workspaces (Milestone 1)

Status: **Rehearsed** on a Neon branch (30 Nov 2026), waiting for approval of the production migration. Nothing in production changes until the rehearsal on a Neon branch passes and the production migration is approved separately.
Date: 30 Nov 2026

## Why

Today every account belongs to **at most one team** (`User.teamId`), and every record is either "mine" (`teamId` null) or "my team's" (`teamId` set). Access checks are built from that pair, mostly through `scopeFilter` (`src/lib/ai/scope.ts`) and `task-access.ts`.

That rules out things Vyris needs next:
- An agency keeping a **separate workspace per client** (the commercial priority).
- One account with both a **Work** and a **Student** workspace.

## Scope of Milestone 1

In scope:
- `Workspace` and `WorkspaceMember` tables, with a `mode` of `WORK` or `STUDENT`.
- Moving every existing account and record into a workspace, with nothing lost and nothing visible changing.
- Every access check scoped to the **active workspace**.
- A workspace switcher, plus "Create workspace" (Work or Student).
- A Student workspace shows a **basic shell**: the existing shared modules (Dashboard, Projects, Calendar, Documents, AI), clearly marked as early.
- Regression and isolation tests.

**The theme doesn't change.** No changes to colours, fonts, Tailwind tokens, global CSS or the overall look. The switcher and the Student shell are built from the existing components and classes only. A Student workspace looks exactly like a Work one; only its menu items differ.

Out of scope (later milestones): courses, assignments, the study planner, the document editor, boards, real-time features, 3D, per-project members, file storage changes, and dropping old columns.

## Rule 1: existing users see no change

After the migration, every user lands in exactly the workspace that holds everything they can see today:

| Today | After the migration |
|---|---|
| User with a team | Member of that team's WORK workspace. Their private records (`teamId` null) move into the **same** workspace and stay private, so their screens look exactly as they do now. |
| User with no team | Owner of a new personal WORK workspace named "<name>'s workspace" (or "My workspace"). All their records move into it. |

Visibility inside a workspace stays exactly as it works today:
- **Private** (`teamId` null): only the owner sees it.
- **Shared** (`teamId` = the workspace's team): every member sees it.

Nobody gains or loses access to any record.

## Data model

```prisma
enum WorkspaceMode { WORK STUDENT }
enum WorkspaceRole { OWNER ADMIN MEMBER }

model Workspace {
  id        String        @id @default(cuid())
  name      String
  mode      WorkspaceMode @default(WORK)
  /// Every workspace has exactly one Team row. Team stays the "shared with
  /// these people" group, so the existing teamId columns keep their meaning.
  teamId    String        @unique
  team      Team          @relation(fields: [teamId], references: [id])
  createdAt DateTime      @default(now())
  members   WorkspaceMember[]
}

model WorkspaceMember {
  workspaceId String
  userId      String
  role        WorkspaceRole @default(MEMBER)
  joinedAt    DateTime      @default(now())
  @@id([workspaceId, userId])
  @@index([userId])
}

// User gains: activeWorkspaceId String? (the workspace the app opens in)
// Project, Decision, Objective, StrategicBet, Risk, Contact, Document,
// AutomationRule, Commitment, AiConversation, Memory gain: workspaceId String? + index
// Task, KeyResult, DecisionOption, ProjectEmail: no column. They follow their
// parent (task -> project.workspaceId), so they can't drift out of sync.
```

### Why each workspace gets a Team row

`teamId` is used as the "shared" marker in about 30 files: API routes, pages, `sharing.ts` and the AI tools. Giving each workspace its own Team keeps that marker meaning "shared with this workspace's members", and **keeps the change small**. Old teams become workspaces 1:1, and a new workspace creates its own team.

### Active workspace and the old `User.teamId`

- `User.activeWorkspaceId` decides which workspace the app shows.
- **During Milestone 1, `User.teamId` and `User.accessLevel` become a cache of the active workspace** (its team and the user's role there). Switching workspace updates them in the same transaction. Code that still reads `user.teamId` keeps working and always points at the *active* workspace.
- This is transitional. A later milestone removes the cache once every reader uses `getScope()`. It's recorded here so it isn't mistaken for the final design.
- Limitation: the active workspace is per user, not per browser tab. Two tabs in different workspaces follow whichever was switched last, and the page reloads on switch.

## Access rule (the core change)

`getScope(userId)` returns `{ userId, workspaceId, teamId }` for the active workspace, **after checking the user is a member**. If they aren't (removed, or the workspace was deleted), it falls back to another workspace they belong to.

`scopeFilter(scope)` changes from

```
ownerId = me  OR  teamId = myTeam
```

to

```
workspaceId = active  AND  (ownerId = me  OR  teamId = activeTeam)
```

Tasks: `project.workspaceId = active AND (owner = me OR assignee = me OR project visible)`.

The `workspaceId = active` part is what stops a user's own Work records from appearing in their Student workspace (and the reverse).

Every route that builds its own `OR` (about 20 files: documents, contacts, objectives, risks, bets, decisions, drift signals, team, invites, sharing) is changed to use `scopeFilter` or `getScope`. Creates set `workspaceId` from the scope, **never from the request body**.

Membership changes (invites, accepting an invite, removing a member) write `WorkspaceMember` as well as the existing team fields.

## Migration plan

All steps are **additive**. No column or table is dropped in Milestone 1.

1. **Schema migration (additive):** new enums and tables, nullable `workspaceId` columns, `User.activeWorkspaceId`, indexes.
2. **Backfill script** (`scripts/backfill-workspaces.mjs`). Idempotent, so it's safe to rerun, and it runs in one transaction per team or user:
   - each `Team` → a WORK `Workspace` with that `teamId`; each member → `WorkspaceMember` (ADMIN → `ADMIN`, the earliest admin → `OWNER`, others → `MEMBER`);
   - each user without a team → a new Team + WORK Workspace + an OWNER membership, then set `User.teamId` to it **only as the cache**. Their records keep `teamId = null`, so they stay private and nothing becomes shared;
   - each record → `workspaceId` = the workspace of its `teamId` if set, else the workspace of its owner's team or personal workspace;
   - each user → `activeWorkspaceId`.
3. **Verification script** (`scripts/verify-workspaces.mjs`). Read-only. Fails if:
   - any domain row has `workspaceId` null;
   - any user has no membership or no active workspace;
   - for every user, the set of record IDs visible under the **old** rule differs from the set visible under the **new** rule, per model. This is the "no disruption" proof.
4. **Code switch:** the new `scopeFilter` / `getScope`, the route sweep, the switcher UI.
5. **Later, a separate milestone:** make `workspaceId` NOT NULL, then remove the `User.teamId` cache. Needs its own approval.

### Rehearsal (before anything touches production)

1. Create a **Neon branch** of the production database (an instant private copy).
2. Point a local `.env.local` at the branch (the connection string stays on your machine; I don't print it).
3. Run the migration, then the backfill, then the verification script on the branch. Run it twice to prove the backfill is safe to rerun.
4. Run the app locally against the branch and click through Projects, Strategy, Decisions, Risks, Contacts, Documents, Inbox and AI chat with a solo account and a team account.
5. Share the verification output and the results with you.
6. **Production migration happens only after your separate approval.** It ships by merging to `main`, since migrations run in the Vercel build, followed by the backfill run and then the verification run.

### Rollback

- The schema change is additive, so the previous app version still works against the migrated database. To roll back, redeploy the previous Vercel deployment; the new columns are simply ignored.
- Neon point-in-time restore is the last resort for data problems.

## Tests

- Unit tests for the new `scopeFilter` / `getScope` (pure functions, no DB).
- Isolation tests (stubbed Prisma, like the existing tests): for each main route, a user in workspace A gets 404/403 for workspace B's records, and creates land in the active workspace even if the body names another one.
- The verification script against the Neon branch (real data, old vs new visibility).
- Existing 12 unit test files must keep passing.

## Open questions for review

1. Should a personal user's new workspace be named "<Name>'s workspace" (proposed) or just "Personal"?
2. Should the switcher go in the sidebar header (proposed) or the top bar?
3. Should the Student shell show only Dashboard, Projects, Calendar, Documents and AI (proposed), or every Work module until Student features exist?

## Rehearsal results (30 Nov 2026, Neon branch `workspaces-rehearsal`, a copy of production)

- `prisma migrate deploy` applied both migrations. 12 users and 2 teams became 11 workspaces (2 team, 9 personal), 12 memberships, exactly one owner each.
- `verify-workspaces.mjs`: **0 problems** over 84 user × module comparisons. Every user sees exactly the same records as before.
- Ran the backfill a second time: same counts, still 0 problems (safe to rerun).
- Local click-through against the copy with two throwaway test accounts:
  - sign-up and first login create a personal workspace; the dashboard loads normally;
  - "New workspace" (Student) from the sidebar: Student menu shown, no theme change;
  - projects stay in their workspace (Work and Student lists are separate); switching to a made-up workspace id returns 404;
  - team: invite, accept (adds the workspace), the new member sees only shared projects, can't edit or add tasks to the owner's records before joining (404), the invite can't be reused (410);
  - leaving the team: back to the personal workspace, private records go with them, shared ones stay with the team.
- After the click-through, the 12 original users still show 0 problems.
- Two bugs found and fixed: (1) a new account's first page timed out (per-user lock inside a 5 s transaction); now the workspace is created at sign-up and the fallback uses fixed per-user ids with upserts, no lock. (2) Leaving a team timed out over a slow connection; that one transaction now allows 30 s.

### Known limitations (accepted for Milestone 1)
- The morning brief, founder update and trend snapshots use the workspace that's open. Identical for everyone today (one workspace each).
- The active workspace is per account, not per browser tab.
- While the page loads, the Work menu shows for a moment before a Student menu.
- The Home page in a Student workspace is the same Home page (Work cards, empty).
