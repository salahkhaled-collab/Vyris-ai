# Vyris realtime server

Live co-editing for Docs (ADR 0003 increment 3, ADR 0002 section 3, option A).
It is a [Hocuspocus](https://tiptap.dev/docs/hocuspocus) v2 (Yjs) server. It
runs apart from Vercel, because Vercel cannot hold websockets.

- **Auth:** the app checks access, then issues a 10-minute pass for one doc
  (`src/lib/realtime-token.ts`). This server only verifies the pass. The
  document name is the doc id.
- **Storage:** Postgres table `"Doc"`. The server saves the Yjs state in
  `ydoc` and the readable copy in `content` and `text`. It also sets
  `updatedAt` and `updatedById`. At most once per author per 10 minutes, it adds
  a `DocVersion` snapshot and an `edited` activity event. Each save is one
  transaction. Saves are debounced: 2 s, and at most 10 s apart.
- **First open:** a doc with no `ydoc` starts from its `content` JSON.
- **Deleted docs:** nothing is saved, and every connection to the doc closes.
- **Limit:** a doc whose Yjs state is over 5 MB is not loaded or saved.
- **Health:** `GET /health` returns `200 ok`.

## Environment

| Variable | Value |
|---|---|
| `DATABASE_URL` | The **direct (unpooled)** Neon URL, with `?sslmode=require`. If `DIRECT_URL` is also set, the server uses `DIRECT_URL`. |
| `REALTIME_SECRET` | The same value as `REALTIME_SECRET` on Vercel. It must be at least 32 characters. Generate it with `openssl rand -base64 48`. |
| `PORT` | Optional. The default is `1234`. |

## Run locally

```bash
REALTIME_SECRET=... DATABASE_URL=... npm run realtime
curl localhost:1234/health   # ok
```

In the app's `.env.local`, set `NEXT_PUBLIC_REALTIME_URL=ws://localhost:1234`
and the same `REALTIME_SECRET`.

## Deploy on Fly.io

Run these commands from the repo root. The Docker build context must be the
root, because the image also copies `src/lib/realtime-token.ts`.

```bash
fly launch --no-deploy --config realtime/fly.toml --dockerfile realtime/Dockerfile
fly secrets set --config realtime/fly.toml DATABASE_URL="postgres://...?sslmode=require" REALTIME_SECRET="..."
fly deploy --config realtime/fly.toml --dockerfile realtime/Dockerfile
curl https://<app>.fly.dev/health
```

Keep a single machine (`fly scale count 1`). Each open doc lives in the memory
of one server. With two machines, two people on the same doc could reach
different machines and miss each other's edits. Scaling out needs the
Hocuspocus Redis extension.

## Deploy on Render

1. Create a **Web Service** from the repo. Set **Runtime** to Docker,
   **Dockerfile path** to `realtime/Dockerfile` and **Docker context** to `.`.
2. Set the environment variables `DATABASE_URL` and `REALTIME_SECRET`. Render
   sets `PORT`, and the server reads it.
3. Set **Health check path** to `/health`. Use a paid instance with 1
   instance: free instances sleep, which drops live sessions.

## Vercel settings

- `NEXT_PUBLIC_REALTIME_URL=wss://<host>`, for example
  `wss://vyris-realtime.fly.dev`.
- `REALTIME_SECRET`: the same value as on the server.

Redeploy the app after you change these settings. `NEXT_PUBLIC_*` values are
built into the client bundle.
