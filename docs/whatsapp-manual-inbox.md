# Manual WhatsApp inbox — architecture

Direction (Wilson, 16 Dec 2026): users connect their own WhatsApp account as
a linked device (QR scan, like WhatsApp Web) and chat manually inside
Prospect OS. The app reads their chats to display the inbox. **No automation**
— no bulk, sequences, templates, scheduling or auto-replies.

## Pieces

```
Browser (/whatsapp)
  → Prospect OS API  /api/integrations/whatsapp        (auth: workspace member,
                                                        per-user session key)
  → whatsapp-worker  worker/whatsapp-worker/           (always-on, Baileys
                                                        linked-device sessions)
  → WhatsApp servers
Worker → /api/integrations/whatsapp/webhook            (status + messages,
                                                        shared-secret bearer)
Supabase: whatsapp_connections / whatsapp_messages / whatsapp_manual_sends
          (migration 202612160002, RLS: own rows only)
```

- **Why a worker:** a linked-device session is a persistent WebSocket; it
  cannot live in Vercel serverless functions. Deploy `worker/whatsapp-worker`
  on a small always-on host with a persistent volume.
- **Credentials** stay on the worker volume only — never in the browser,
  never in the Prospect OS database. Disconnect logs out and wipes them.
- **Manual-only enforcement is server-side** (`lib/whatsapp-manual.ts`):
  sends must be `humanInitiated`, one recipient, plain text; automation-shaped
  fields (recipients/bulk/template/schedule/…) are rejected; pacing caps
  (≥5s between sends, ≤60/hour/number) use `whatsapp_manual_sends`.
- **Honest availability:** until `WHATSAPP_WORKER_URL`/`WHATSAPP_WORKER_SECRET`
  are set in Vercel, the UI says the service is not set up — no dead button.

## Risk (shown to users, acknowledgement required before pairing)

Linked-device clients are unofficial. WhatsApp may restrict or ban numbers it
detects using them, especially for bulk/cold outreach that draws reports.
Manual, human-paced, one-to-one chatting lowers that risk; it does not remove
it. Recommend users connect a number they can afford to lose and only message
people who expect to hear from them. The official route for automated/opted-in
messaging is the WhatsApp Business Platform (Cloud API) — separate future work.

## Go-live checklist (each step needs Wilson's approval)

1. Merge this PR.
2. Apply migration `202612160002_whatsapp_manual_inbox.sql` in Supabase
   (supabase-rose-dog).
3. Deploy the worker (host + volume + TLS), set `WORKER_SECRET`.
4. Set `WHATSAPP_WORKER_URL` + `WHATSAPP_WORKER_SECRET` in Vercel Production,
   redeploy.
5. Test with a throwaway number: pair via QR, receive a message, reply
   manually, disconnect (session wiped), confirm another member cannot see
   the chats.
