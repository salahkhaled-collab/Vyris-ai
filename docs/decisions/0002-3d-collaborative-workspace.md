# ADR 0002: 3D collaborative workspace ("Spaces")

Status: proposed (3 Dec 2026). Nothing below is built yet except where marked "exists".

## 1. What exists today (analysis)

**Stack.** Next.js 14 App Router on Vercel (serverless functions only), Prisma 5 on Neon Postgres, NextAuth (JWT sessions; Google sign-in, credentials, Outlook connect-only), Tailwind with a fixed theme (owner rule: never change colours, fonts or tokens), AI through a Python LLM endpoint with an approval-first tool system.

**Data that the 3D workspace must reuse, not duplicate:**

| Thing | Model | Notes |
|---|---|---|
| Workspaces and members | `Workspace`, `WorkspaceMember` (ADR 0001) | Every access check is scoped to the active workspace through `getScope()` (`src/lib/task-access.ts`) and `scopeFilter()` (`src/lib/ai/scope.ts`). Team workspaces (`isTeam`) are the unit of collaboration; Work and Student modes already exist. |
| Projects | `Project` | owner, team marker (`teamId` = shared), workspace. Student mode calls them "Group projects". |
| Tasks | `Task` | owner, `assigneeId`, status (incl. BLOCKED with reason), due date, project. Access rules in `taskAccessWhere`/`taskManageWhere`. |
| Files | `Document` | **Uploaded files only** (bytes in Postgres). There is no editable document, comment, whiteboard or activity log yet. |
| Decisions, risks, OKRs | `Decision`, `Risk`, `Objective`, `StrategicBet` | Work mode. Can be linked from a space. |
| Courses, assignments | `Course`, `Assignment` | Student mode, private to each student today. |
| Team chat | `TeamMessage` | Per team, no threads. |
| AI | `src/lib/ai/assistant.ts`, `tools.ts`, `actions.ts` | Tools that change data return `awaiting_user_approval`; the user approves each action. Context per workspace (`context.ts`). |
| 3D | `three`, `@react-three/fiber@8`, `@react-three/drei@9` (exists, `/study/room`) | Loaded only on its page. |

**Hard constraints found:**
1. **Vercel cannot hold WebSocket connections.** Real-time sync (presence, live cursors, co-editing) needs a separate always-on service. This is the biggest architecture decision (section 3).
2. Production database changes need a rehearsal on a Neon branch and a separate owner approval (standing rule).
3. Merging to `main` deploys to production.
4. Egypt's data-protection rules apply. Collaborative document content is personal data; keep it in our own database where possible.

**Overlap with what was just built.** The current `/study/room` (desks and books) is a decorative view, which the new spec explicitly rules out. It is retired when Project Spaces ship (phase 2), and its data (assignments) becomes items on a student group project's space.

## 2. What we build (target)

A **Space** is the spatial view of one project. Items sit on a large 3D plane (a canvas with depth, soft shadows, slight perspective; not rooms, not avatars walking). Each item is a real Vyris object:

| Item kind | Backed by | Opens |
|---|---|---|
| Document | new `Doc` (collaborative rich text) | Tiptap editor overlay, co-editing |
| Note | `Doc` with `kind = NOTE` (short) | same editor, compact |
| Whiteboard | new `Doc` with `kind = BOARD` | Excalidraw overlay, co-editing |
| Task / task board | existing `Task` | existing task panel |
| File | existing `Document` | download / preview |
| Decision | existing `Decision` (Work) | existing decision panel |
| Assignment | existing `Assignment` (Student) | assignment panel |
| Link / reference | `SpaceItem` with a URL | opens in a new tab |

**Connections** are lines between items (research → document, task → milestone, decision → project) stored as `SpaceLink`.

**Presence** is shown as small initials chips on the items people have open, plus a presence panel (online, viewing, editing, focus status). Presence is ephemeral (realtime service), never stored.

**2D and 3D are two views of the same data.** The 2D project page gets the same Docs, comments and activity. A "3D / 2D" switch keeps the selected item.

## 3. Real-time architecture (decision needed)

All co-editing uses **Yjs** (CRDT: conflict-free merging, offline-tolerant). Tiptap and Excalidraw both have Yjs bindings. The open question is where the Yjs server runs:

| Option | How | Pros | Cons |
|---|---|---|---|
| **A. Hocuspocus on a small server (recommended)** | Tiptap's open-source Yjs server on Fly.io or Render, about USD 5-10/month. Auth: it verifies a short-lived token our Next.js API issues after `getScope` + project access checks. Persistence: writes the Yjs state to our Neon `Doc.state` column. | Data stays in our database, no per-user fees, one Yjs server for docs, boards and presence (awareness). | One more thing to deploy and watch (a solo founder must keep it up). |
| B. Liveblocks (hosted) | Liveblocks Yjs provider + presence. Auth through our API. | Nothing to run; presence UI helpers. | Monthly cost grows with usage; document state lives on Liveblocks' servers too (extra data transfer abroad); vendor lock-in. |
| C. Polling only (no realtime) | Save every few seconds through our API. | No new service. | Not real co-editing; fails the spec's "like Google Docs" requirement. |

Recommendation: **A**, with Liveblocks as the fallback if running a server is not acceptable.

## 4. Database changes (all additive; nothing dropped)

```
Doc            id, workspaceId, projectId?, ownerId, kind (DOC|NOTE|BOARD), title,
               visibility (PRIVATE|PROJECT), state Bytes (Yjs update), text (plain text
               for search and AI), updatedAt, createdAt
SpaceItem      id, projectId, workspaceId, kind, refId? (Doc/Task/Document/Decision/
               Assignment id), url?, x, y, z, w, h, color?, createdById, updatedAt
SpaceLink      id, projectId, workspaceId, fromItemId, toItemId, kind?, label?, createdById
Comment        id, workspaceId, projectId, docId? | itemId?, anchor? (Yjs relative
               position), authorId, body, resolvedAt?, createdAt
ActivityEvent  id, workspaceId, projectId, actorId, verb (created|edited|completed|
               commented|linked|shared), targetKind, targetId, at
               (one row per meaningful action, edits coalesced to 1 per 10 min per doc,
               so contribution views show real work, not time spent)
```

Permissions reuse the project rules: you can see a space, item or doc if you can see its project (`scopeFilter`), and a `PRIVATE` doc only if you own it. All writes take `workspaceId` from the server scope, never the request (same rule as ADR 0001). The realtime token encodes `{userId, docId, canEdit}` and expires in 10 minutes.

## 5. Components to build

- `src/lib/spaces/*`: layout, permissions (`canSeeDoc`, `canEditDoc`), activity logging, contribution summary (pure, tested).
- API: `/api/spaces/[projectId]` (items, links), `/api/docs` CRUD, `/api/docs/[id]/token` (realtime token), `/api/comments`, `/api/activity`.
- `realtime/` (separate deploy): Hocuspocus server, token check, Postgres persistence, rate limits.
- 3D: `SpaceCanvas` (R3F plane, items as cards, links as lines, camera pan/zoom, keyboard navigation), `SpaceItemCard`, `PresenceChips`, `Minimap`.
- Panels (2D overlays): left nav + project selector, presence panel, properties panel, `DocEditor` (Tiptap + collaboration + cursors), `BoardEditor` (Excalidraw), comments, AI panel, search/quick actions, 3D/2D switch.
- AI tools (approval-first): `summarize_project`, `find_unstarted_tasks`, `find_blockers`, `find_duplicate_research`, `check_doc_consistency`, `suggest_assignments` (read-only, or proposals the user approves).
- Student: responsibilities = task assignees; contribution overview from `ActivityEvent` (counts of completed tasks, docs created, comments, edits sessions), never "minutes edited".

## 6. Plan (each phase: tests + build + rehearsal where the DB changes + owner approval before merge)

| Phase | Ships | DB change | Rough size |
|---|---|---|---|
| 1 (built 3 Dec) | Space canvas for a project with real tasks and files as cards, pan/zoom, drag to arrange (positions saved), item list with arrow-key navigation, task status from the card panel, 2D/3D switch. `/projects/[id]/space` | `SpaceItem` | done |
| 2 | `Doc` (single-user editing, Tiptap), notes, connections UI (`SpaceLink`), minimap, retire `/study/room` | `Doc`, `SpaceLink` | ~1 week |
| 3 | Realtime service: presence, co-editing, live cursors, comments | `Comment` | ~1-2 weeks, needs the section 3 decision |
| 4 | Whiteboards (Excalidraw + Yjs), spatial grouping | none | ~1 week |
| 5 | AI collaboration tools (approval-first) | none | ~1 week |
| 6 | Student group mode (responsibilities, contribution overview), team activity feed, notifications | `ActivityEvent` | ~1 week |
| 7 | Performance (instancing, culling, lazy panels), multi-user tests with 5 browser sessions | none | ~1 week |

## 7. Risks

- Realtime service uptime is now our responsibility (option A).
- Excalidraw is large (~1 MB); load it only when a board opens.
- Collaborative content is personal data under Egypt's PDPL; Neon (and the realtime server) are outside Egypt, so the transfer-permit question in the research notes applies.
- Scope: this is roughly 7-9 weeks of work for one developer; each phase must be usable on its own.
