begin;

-- WhatsApp presence verification badge (Wilson, 16 Dec 2026): a member
-- manually checks ONE prospect number at a time ("is this number on
-- WhatsApp?") through the workspace's connected channel, and the CRM
-- shows the badge. This table is the pacing/cache/audit record for those
-- checks: fresh results (<24h) are reused instead of probing WhatsApp
-- again, and per-workspace caps are counted from it. No bulk checking.
-- FILE ONLY until Wilson separately approves applying it live
-- (apply 202612160002 + 202612160003 first, then this).
-- Additive/defensive, safe to re-run.

create table if not exists public.whatsapp_verification_checks (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  recipient_phone text not null,
  on_whatsapp boolean not null,
  checked_at timestamptz not null default now()
);

-- Latest badge for a number in a workspace.
create index if not exists whatsapp_verification_checks_badge_idx
  on public.whatsapp_verification_checks (workspace_id, recipient_phone, checked_at desc);

-- Rolling-hour pacing count per workspace.
create index if not exists whatsapp_verification_checks_recent_idx
  on public.whatsapp_verification_checks (workspace_id, checked_at desc);

-- RLS: workspace members read their workspace's badges; writes go through
-- the service role (API route), which enforces manual-only pacing.
alter table public.whatsapp_verification_checks enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where schemaname = 'public'
      and tablename = 'whatsapp_verification_checks'
      and policyname = 'whatsapp_verification_checks_member_read') then
    create policy whatsapp_verification_checks_member_read
      on public.whatsapp_verification_checks
      for select using (exists (
        select 1 from public.workspace_members wm
        where wm.workspace_id = whatsapp_verification_checks.workspace_id
          and wm.user_id = auth.uid()));
  end if;
end $$;

commit;
