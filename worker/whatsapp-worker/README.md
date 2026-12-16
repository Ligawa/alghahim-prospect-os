# WhatsApp worker (manual inbox)

Always-on linked-device service for the Prospect OS manual WhatsApp inbox.
A linked-device session holds a persistent WebSocket, so this cannot run in
Vercel serverless — deploy it on any small always-on host (VPS, Fly.io,
Railway, Render…) with a persistent volume for `SESSION_DIR`.

**Manual only, workspace-shared.** A manager pairs the workspace number by QR
(like WhatsApp Web); every member then reads the shared one-to-one chats in
Prospect OS and types/sends replies one at a time (audited per sender).
There are no bulk, broadcast, template, scheduled or auto-reply endpoints —
by design, in the worker and in the Prospect OS API.

**Risk.** Linked-device clients are unofficial; WhatsApp may restrict or ban
numbers, especially for cold/bulk outreach. Manual one-to-one use lowers the
risk, it does not remove it. The UI shows this warning and requires explicit
acknowledgement before pairing. The official alternative is the WhatsApp
Business Platform (Cloud API) with recipient opt-in.

## Run

```bash
cp .env.example .env   # set WORKER_SECRET
docker build -t whatsapp-worker .
docker run -d --env-file .env -p 8787:8787 -v wa-data:/data whatsapp-worker
```

Then in Vercel (Production, server-only):

```
WHATSAPP_WORKER_URL=https://<worker-host>
WHATSAPP_WORKER_SECRET=<same WORKER_SECRET>
```

Until those are set, Prospect OS reports the inbox as not set up instead of
showing a connect button that cannot work.

## Security notes

- Session credentials on the volume are effectively full WhatsApp account
  access for each connected workspace number. Encrypt the volume, restrict host access,
  never expose the worker publicly without TLS, and keep `WORKER_SECRET`
  long/random. Disconnect wipes the session directory.
- One session per workspace (`workspace:workspaceId`), shared by all its
  members; other workspaces never see its chats. Groups/broadcast ignored.
- Scale: each connected workspace number is one WebSocket + small chat cache.
  A 1–2 GB VPS comfortably holds dozens of sessions; shard by session key
  beyond that.
