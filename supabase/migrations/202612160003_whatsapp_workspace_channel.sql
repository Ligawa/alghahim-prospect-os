begin;

-- Workspace-shared WhatsApp channel (Wilson, 16 Dec 2026): ONE number per
-- workspace, connected by a manager/admin; every member can read the shared
-- inbox and send manual messages through it. Sends stay audited per sender
-- (whatsapp_manual_sends.user_id). Supersedes the per-user model in
-- 202612160002. FILE ONLY until Wilson separately approves applying live
-- (apply 202612160002 first, then this). Additive/defensive, safe to re-run.

-- Connections: one row per workspace; connected_by = manager who paired it.
alter table public.whatsapp_connections
  add column if not exists connected_by uuid;
update public.whatsapp_connections
  set connected_by = user_id where connected_by is null;
delete from public.whatsapp_connections c
  using public.whatsapp_connections newer
  where c.workspace_id = newer.workspace_id
    and (c.updated_at, c.user_id) < (newer.updated_at, newer.user_id);
alter table public.whatsapp_connections
  drop constraint if exists whatsapp_connections_pkey;
alter table public.whatsapp_connections
  alter column user_id drop not null;
do $$
begin
  if not exists (select 1 from pg_constraint
      where conname = 'whatsapp_connections_workspace_pkey') then
    alter table public.whatsapp_connections
      add constraint whatsapp_connections_workspace_pkey primary key (workspace_id);
  end if;
end $$;

-- Messages: shared per workspace; user_id kept nullable for sender
-- attribution when known (worker events do not identify the member).
alter table public.whatsapp_messages
  alter column user_id drop not null;
delete from public.whatsapp_messages m
  using public.whatsapp_messages dup
  where m.workspace_id = dup.workspace_id
    and m.wa_message_id = dup.wa_message_id
    and m.id > dup.id;
alter table public.whatsapp_messages
  drop constraint if exists whatsapp_messages_workspace_id_user_id_wa_message_id_key;
do $$
begin
  if not exists (select 1 from pg_constraint
      where conname = 'whatsapp_messages_workspace_message_key') then
    alter table public.whatsapp_messages
      add constraint whatsapp_messages_workspace_message_key
      unique (workspace_id, wa_message_id);
  end if;
end $$;
create index if not exists whatsapp_messages_channel_thread_idx
  on public.whatsapp_messages (workspace_id, chat_jid, sent_at desc);

-- Manual sends: user_id = the member who sent (audit). Pacing is per channel.
create index if not exists whatsapp_manual_sends_channel_recent_idx
  on public.whatsapp_manual_sends (workspace_id, created_at desc);

-- RLS: workspace members read the shared channel + messages; the send
-- audit log is readable by managers/admins only. Writes: service role.
drop policy if exists whatsapp_connections_own_read on public.whatsapp_connections;
drop policy if exists whatsapp_messages_own_read on public.whatsapp_messages;
drop policy if exists whatsapp_manual_sends_own_read on public.whatsapp_manual_sends;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_connections'
      and policyname = 'whatsapp_connections_member_read') then
    create policy whatsapp_connections_member_read on public.whatsapp_connections
      for select using (exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = whatsapp_connections.workspace_id
          and wm.user_id = auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_messages'
      and policyname = 'whatsapp_messages_member_read') then
    create policy whatsapp_messages_member_read on public.whatsapp_messages
      for select using (exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = whatsapp_messages.workspace_id
          and wm.user_id = auth.uid()));
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_manual_sends'
      and policyname = 'whatsapp_manual_sends_manager_read') then
    create policy whatsapp_manual_sends_manager_read on public.whatsapp_manual_sends
      for select using (exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = whatsapp_manual_sends.workspace_id
          and wm.user_id = auth.uid()
          and lower(wm.role) in
            ('workspace_admin','workspace_owner','manager','admin','owner')));
  end if;
end $$;

commit;
