import { randomUUID } from "node:crypto";
import { Server } from "@hocuspocus/server";
import { Database } from "@hocuspocus/extension-database";
import { Logger } from "@hocuspocus/extension-logger";
import pg from "pg";
import * as Y from "yjs";
import { verifyRealtimeToken, type RealtimeClaims } from "../src/lib/realtime-token";
import { MAX_YDOC_BYTES, contentToYdoc, docText, versionDue, ydocToContent } from "./doc-state";

const SECRET = process.env.REALTIME_SECRET ?? "";
const DB_URL = process.env.DIRECT_URL || process.env.DATABASE_URL || "";
const PORT = Number(process.env.PORT) || 1234;
if (SECRET.length < 32) throw new Error("REALTIME_SECRET must be set (at least 32 characters, same value as on Vercel)");
if (!DB_URL) throw new Error("DATABASE_URL (or DIRECT_URL) must be set");

const pool = new pg.Pool({ connectionString: DB_URL, max: 5 });
pool.on("error", (err) => console.error("[realtime] idle db client error", err.message));

type Ctx = { claims?: RealtimeClaims };

const server = Server.configure({
  port: PORT,
  quiet: true,
  debounce: 2000,
  maxDebounce: 10000,

  async onAuthenticate({ token, documentName }) {
    const claims = verifyRealtimeToken(token, documentName, SECRET);
    if (!claims) throw new Error("not authorized");
    return { claims } satisfies Ctx;
  },

  async onRequest({ request, response }) {
    if (request.url?.split("?")[0] === "/health") {
      response.writeHead(200, { "Content-Type": "text/plain" });
      response.end("ok");
      throw null;
    }
  },

  extensions: [
    new Logger({ onChange: false, onRequest: false, onUpgrade: false }),
    new Database({
      async fetch({ documentName }) {
        const { rows } = await pool.query<{ ydoc: Buffer | null; content: unknown; kind: string }>(
          'SELECT ydoc, content, kind FROM "Doc" WHERE id = $1',
          [documentName]
        );
        if (!rows[0]) throw new Error("doc not found");
        if (rows[0].kind === "BOARD") throw new Error("boards are not live-editable");
        if (rows[0].ydoc) {
          if (rows[0].ydoc.byteLength > MAX_YDOC_BYTES) throw new Error("doc too large for live editing");
          return new Uint8Array(rows[0].ydoc);
        }
        return Y.encodeStateAsUpdate(contentToYdoc(rows[0].content));
      },

      async store({ documentName, document, context, instance }) {
        const state = Y.encodeStateAsUpdate(document);
        if (state.byteLength > MAX_YDOC_BYTES) {
          console.warn(`[realtime] ${documentName}: state ${state.byteLength} bytes over limit, not saved; closing`);
          instance.closeConnections(documentName);
          return;
        }
        const content = ydocToContent(document);
        const userId = (context as Ctx)?.claims?.u ?? null;
        const db = await pool.connect();
        try {
          await db.query("BEGIN");
          const { rows } = await db.query<{ title: string; visibility: string; projectId: string | null; workspaceId: string }>(
            'SELECT title, visibility, "projectId", "workspaceId" FROM "Doc" WHERE id = $1 FOR UPDATE',
            [documentName]
          );
          const doc = rows[0];
          if (!doc) {
            await db.query("ROLLBACK");
            instance.closeConnections(documentName);
            return;
          }
          await db.query(
            `UPDATE "Doc" SET ydoc = $2, content = $3::jsonb, text = $4, "updatedAt" = (now() AT TIME ZONE 'UTC'), "updatedById" = COALESCE($5, "updatedById") WHERE id = $1`,
            [documentName, Buffer.from(state), JSON.stringify(content), docText(content), userId]
          );
          if (userId) {
            const last = await db.query<{ createdAt: Date }>(
              'SELECT "createdAt" FROM "DocVersion" WHERE "docId" = $1 AND "authorId" = $2 ORDER BY "createdAt" DESC LIMIT 1',
              [documentName, userId]
            );
            if (versionDue(last.rows[0]?.createdAt ?? null)) {
              await db.query(
                `INSERT INTO "DocVersion" (id, "docId", title, content, "authorId", "createdAt") VALUES ($1, $2, $3, $4::jsonb, $5, (now() AT TIME ZONE 'UTC'))`,
                [randomUUID(), documentName, doc.title, JSON.stringify(content), userId]
              );
              await db.query(
                `INSERT INTO "ActivityEvent" (id, "workspaceId", "projectId", "actorId", verb, "targetKind", "targetId", summary, "createdAt")
                 VALUES ($1, $2, $3, $4, 'edited', 'DOC', $5, $6, (now() AT TIME ZONE 'UTC'))`,
                [
                  randomUUID(),
                  doc.workspaceId,
                  doc.visibility === "PROJECT" ? doc.projectId : null,
                  userId,
                  documentName,
                  doc.title.replace(/\s+/g, " ").trim().slice(0, 140),
                ]
              );
            }
          }
          await db.query("COMMIT");
        } catch (err) {
          await db.query("ROLLBACK").catch(() => {});
          console.error(`[realtime] ${documentName}: store failed`, (err as Error).message);
          throw err;
        } finally {
          db.release();
        }
      },
    }),
  ],
});

server.listen().then(() => console.log(`[realtime] listening on :${PORT}`));
