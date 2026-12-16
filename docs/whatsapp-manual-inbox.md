# Workspace WhatsApp channel — architecture

Direction (Wilson, 16 Dec 2026): a workspace manager/admin connects ONE
WhatsApp number to the workspace as a linked device (QR scan, like WhatsApp
Web). Every member can then read the shared inbox and chat manually —
including starting a conversation by clicking a business number on a CRM
prospect record, with the send synced back to the CRM timeline/stage.
**No automation** — no bulk, sequences, templates, scheduling or auto-replies.

## Permissions

| Action | Who |
|---|---|
| Connect / disconnect channel, see pairing QR | Manager roles only: `workspace_admin`, `workspace_owner`, `manager`, `admin`, `owner` |
| Read shared chats/messages | Any workspace member |
| Send one manual message | Any workspace member (audited per sender) |
| Read send audit log (RLS) | Managers/admins only |
| Check if a number is on WhatsApp | Any workspace member, manually, one number at a time |

The pairing QR is a credential and is stripped from API responses to
non-managers. Pacing caps (≥5s between sends, ≤60/hour) apply to the shared
number as a whole, whoever sends.

## Pieces

```
Browser (/whatsapp, CRM prospect record)
  → Prospect OS API  /api/integrations/whatsapp   (workspace member;
                                                    manager-gated connect)
  → whatsapp-worker  worker/whatsapp-worker/      (always-on, Baileys;
                                                    session workspace:<id>)
  → WhatsApp servers
Worker → /api/integrations/whatsapp/webhook       (status + messages,
                                                    shared-secret bearer)
Supabase: whatsapp_connections (PK workspace) / whatsapp_messages (shared)
          / whatsapp_manual_sends (per-sender audit)
          / whatsapp_verification_checks (badge cache + pacing)
          migrations 202612160002 + 202612160003 + 202612160004
Audit: workspace_audit_events — connect started / disconnected /
       message sent (actor + recipient last-4)
```

- **Why a worker:** a linked-device session is a persistent WebSocket; it
  cannot live in Vercel serverless functions. Deploy `worker/whatsapp-worker`
  on a small always-on host with a persistent volume.
- **Credentials** stay on the worker volume only — never in the browser,
  never in the Prospect OS database. Disconnect (manager) wipes them.
- **Manual-only enforcement is server-side** (`lib/whatsapp-manual.ts`):
  sends must be `humanInitiated`, one recipient, plain text; automation-shaped
  fields (recipients/bulk/template/schedule/…) are rejected.
- **Honest availability:** until `WHATSAPP_WORKER_URL`/`WHATSAPP_WORKER_SECRET`
  are set in Vercel, the UI says the service is not set up — no dead button.

## Risk (shown to managers, acknowledgement required before pairing)

Linked-device clients are unofficial. WhatsApp may restrict or ban numbers it
detects using them, especially for bulk/cold outreach that draws reports —
and here the number at risk is the workspace's shared business number, with
every member able to read its chats. Manual, human-paced, one-to-one chatting
lowers that risk; it does not remove it. Connect a number the business can
afford to lose and only message people who expect to hear from you. The
official route for automated/opted-in messaging is the WhatsApp Business
Platform (Cloud API) — separate future work.

## Go-live checklist (each step needs Wilson's approval)

1. Merge this PR (PR #104 already merged).
2. Apply migrations `202612160002`, `202612160003`, then `202612160004` in Supabase
   (supabase-rose-dog).
3. Deploy the worker (host + volume + TLS), set `WORKER_SECRET`.
4. Set `WHATSAPP_WORKER_URL` + `WHATSAPP_WORKER_SECRET` in Vercel Production,
   redeploy.
5. Test with a throwaway number: manager pairs via QR, a second member reads
   and replies manually, CRM start-conversation syncs stage, non-manager
   cannot connect/disconnect or see QR, manual WhatsApp check badge works
   and reuses its 24h cache, audit rows recorded, manager
   disconnects (session wiped).

## "On WhatsApp" verification badge

On a CRM prospect record, the WhatsApp button shows a badge once a number
has been checked. Checking is **manual only**: a member presses "Check if
on WhatsApp" for one number; the API asks the worker, which calls Baileys
`onWhatsApp` for that single JID through the connected channel. Opening a
record only reads the cached badge — it never probes WhatsApp, and there
is no bulk/list/search-time checking (mass number probing is what gets
linked-device numbers restricted/banned).

Guardrails (`lib/whatsapp-manual.ts`, enforced server-side): check must be
`humanInitiated`, automation-shaped fields are rejected, ≥10s between
checks and ≤30 checks/hour per workspace (worker adds its own pacing),
results are cached 24h in `whatsapp_verification_checks` and reused
instead of re-probing, and every check is audited
(`whatsapp_presence_checked`, recipient last-4). A "Not on WhatsApp"
badge warns before sending but does not block a manual message.
