-- Public support ticketing (Wilson, 11 Dec 2026): customers create
-- tickets from a workspace's share link / website embed, without a
-- CRM company record. FILE ONLY — do not apply without Wilson's
-- explicit approval. Until applied, the public ticket route answers
-- 503 and the Support queue keeps working as before.
--
-- Additive only: company_id becomes nullable (public tickets have no
-- company; internal tickets still set it), requester columns added.
-- The composite FK (workspace_id, company_id) still applies whenever
-- company_id is present.

alter table public.crm_tickets
  alter column company_id drop not null;

alter table public.crm_tickets
  add column if not exists requester_name text
    check (requester_name is null or char_length(btrim(requester_name)) between 1 and 120),
  add column if not exists requester_email text
    check (requester_email is null or char_length(requester_email) <= 254),
  add column if not exists category text
    check (category is null or category in ('General', 'Billing', 'Technical', 'Account', 'Other')),
  add column if not exists source text
    check (source is null or source in ('share_link', 'embed', 'internal')),
  add column if not exists consent_at timestamptz;

create index if not exists crm_tickets_workspace_source_idx
  on public.crm_tickets(workspace_id, source, created_at desc);

-- Live chat lifecycle (Wilson, 11 Dec 2026): claim / refer / escalate.
alter table public.live_chat_conversations
  add column if not exists assigned_to uuid references auth.users(id) on delete set null,
  add column if not exists claimed_at timestamptz,
  add column if not exists escalated_at timestamptz;

create index if not exists live_chat_conversations_assignee_idx
  on public.live_chat_conversations(workspace_id, assigned_to, status);
