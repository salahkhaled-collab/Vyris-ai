# ADR 0003: Collaborative workspace (whole app)

Status: proposed (5 Dec 2026). Extends ADR 0002 (3D Spaces): the same data model serves the 2D and 3D views. Owner rules still apply: keep the theme, rehearse every database change on a Neon branch before production, use the AI approval system for every AI change.

## 1. What exists (inventory, 5 Dec)

| Spec area | Exists today | Reuse | Missing |
|---|---|---|---|
| Navigation | Sidebar with Work/Student menus (`src/lib/navigation.ts`), workspace switcher, mobile bar | Groups, `navigationFor(mode)` | Tasks, Whiteboards, Activity entries; collapsible groups |
| Overview | `/dashboard` (Work widgets, Today brief, commitments) and Student home | Morning brief, attention report, pending AI actions | Assigned-to-me, team activity, approvals in one view |
| Projects | `/projects` list with tasks inline, sharing, rename, emails, `/projects/[id]/space` (3D, phase 1) | Project + Task models, access rules (`scopeFilter`, `taskAccessWhere`) | Project page with members, milestones, discussions, activity; board/list/calendar view switch |
| Tasks | Task: title, status (incl. BLOCKED + reason), due, owner, assignee, links to OKRs/bets | `/api/projects/[id]/tasks`, `/api/tasks/[id]` | Priority, subtasks, dependencies, comments, attachments, a cross-project Tasks page (Kanban/List/Calendar) |
| Documents | `Document` = uploaded files only (`/documents`) | Upload/download/sharing | Rich-text docs, co-editing, cursors, comments, mentions, versions (ADR 0002 `Doc`) |
| Whiteboards | none | - | Excalidraw boards |
| Communication | `TeamMessage` team chat (`/comms`), Gmail/Outlook, meeting notes, project emails | All of it | Comments on tasks/docs/projects, mentions |
| Activity | `UserActivityDay` (visit metrics only; `/api/activity`) | - | `ActivityEvent` feed |
| Calendar/Meetings | `/calendar`, `/meetings` (Google + Outlook) | As is | Tasks with due dates on the calendar |
| AI | Assistant with tools + approval (`actions.ts`), brief, founder update, meeting notes | All | Project-aware tools (ADR 0002 phase 5) |
| Personal vs team | Workspaces (ADR 0001): personal and team workspaces; private vs shared projects (`teamId`) | Fully | Private drafts for docs (visibility) |
| Realtime | none (Vercel can't hold sockets) | - | Yjs server (decision pending, ADR 0002 section 3) |

## 2. Data model additions (all additive)

Increment 1:
- `Task.priority` (enum LOW, MEDIUM, HIGH, URGENT; default MEDIUM), `Task.parentId` (subtasks; cascade).
- `TaskDependency (taskId, dependsOnId)`: "task waits on task", same project only.
- `Comment (targetKind TASK|PROJECT|DOC, targetId, authorId, body, mentions)`: one comment system for every object.
- `ActivityEvent (actorId, verb, targetKind, targetId, projectId, summary, createdAt)`: meaningful changes only (created, completed, assigned, commented, shared, uploaded), never views or keystrokes.

Later increments: `Doc` + `DocVersion` (rich text, versions), `SpaceLink`, whiteboards as `Doc(kind=BOARD)`, task attachments via `Document.taskId`.

Visibility rule for all of them: you see an item, comment or activity event only if you can see its project (`scopeFilter`) or it is your own private item. Workspace always comes from the server scope.

## 3. Increments (each one usable alone; tested; rehearsed; owner approves the merge)

| # | Ships | Needs realtime? |
|---|---|---|
| 1 | Tasks: priority, subtasks, dependencies, comments with @mentions; cross-project **Tasks** page with Kanban / List / Calendar; **Activity** feed (workspace + per project); project view switch (list / board / calendar / 3D) | No (refresh every 15 s while open) |
| 2 | **Documents**: rich-text docs (Tiptap), autosave, version history, comments, private/shared, appear as cards in 3D spaces | No (single editor at a time, lock shown) |
| 3 | **Realtime**: co-editing, live cursors, presence, instant task/activity updates | **Yes: owner must pick the server** |
| 4 | **Whiteboards** (Excalidraw), in 2D and as 3D cards | Multi-user needs #3 |
| 5 | **Navigation + Overview redesign** (collapsible groups; assigned-to-me, approvals, activity, meetings, brief in one view); personal vs team sections | No |
| 6 | **AI across the workspace** (summaries, blockers, task proposals, doc improvements) through the approval system | No |
| 7 | 3D Spaces phases 2-7 on top of the above (connections, minimap, presence) | Partly |

"Both views synchronize immediately": 2D and 3D read and write the same API, so one user sees changes at once. Across users, until increment 3, pages refresh every 15 seconds while open.

## 4. Risks

- Size: increments 1-6 are roughly 6-10 weeks for one developer.
- Realtime server choice blocks increment 3 (co-editing, cursors, presence).
- Excalidraw adds about 1 MB; load only on boards.
