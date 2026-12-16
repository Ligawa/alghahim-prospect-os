begin;

-- Manual WhatsApp inbox (Wilson, 16 Dec 2026): per-user linked-device
-- connection, manual one-to-one chatting only, no automation/bulk.
-- FILE ONLY until Wilson separately approves applying it live.
-- Additive/defensive, safe to re-run.
--
-- Session credentials are NOT stored here — they live only on the
-- whatsapp-worker service. These tables hold connection status, the
-- member's own chat history (for inbox display), and a manual-send log
-- used for pacing caps.

create table if not exists public.whatsapp_connections (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  status text not null default 'disconnected',
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);

create table if not exists public.whatsapp_messages (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  wa_message_id text not null,
  chat_jid text not null,
  from_me boolean not null default false,
  body text not null default '',
  sent_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (workspace_id, user_id, wa_message_id)
);

create index if not exists whatsapp_messages_thread_idx
  on public.whatsapp_messages (workspace_id, user_id, chat_jid, sent_at desc);

create table if not exists public.whatsapp_manual_sends (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  recipient_phone text not null,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_manual_sends_recent_idx
  on public.whatsapp_manual_sends (workspace_id, user_id, created_at desc);

-- RLS: a member can read only their OWN connection/messages/sends.
-- Writes go through the service role (API routes + worker webhook).
alter table public.whatsapp_connections enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.whatsapp_manual_sends enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_connections' and policyname = 'whatsapp_connections_own_read') then
    create policy whatsapp_connections_own_read on public.whatsapp_connections
      for select using (user_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_messages' and policyname = 'whatsapp_messages_own_read') then
    create policy whatsapp_messages_own_read on public.whatsapp_messages
      for select using (user_id = auth.uid());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_manual_sends' and policyname = 'whatsapp_manual_sends_own_read') then
    create policy whatsapp_manual_sends_own_read on public.whatsapp_manual_sends
      for select using (user_id = auth.uid());
  end if;
end $$;

commit;
