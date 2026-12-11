begin;

-- Phase 2 §3.1/§3.2/§3.4: sequences, sequence templates, triage archive,
-- and a per-deal probability on lead_outcomes.
--
-- Sequences are per-user in Phase 2 (the Phase 1 lists precedent). Whether
-- templates are shared across the workspace is still open (Phase 2 plan §9
-- question 7); workspace_id on sequence_templates is nullable and unused in
-- Phase 2 so a future sharing decision does not need a second schema change.
-- No existing table is changed except lead_outcomes, which gains one
-- nullable column. No data is deleted.
--
-- NOTE: lead_outcomes has no DDL in this repo (it was created outside the
-- migrations). The probability column is added only if the table exists, so
-- this migration never fails on a database that does not have it yet.

create table if not exists public.sequences (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text,
  status text not null default 'draft'
    check (status in ('draft', 'active', 'paused')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.sequence_steps (
  id uuid primary key default gen_random_uuid(),
  sequence_id uuid not null references public.sequences(id) on delete cascade,
  step_order integer not null check (step_order >= 1),
  step_type text not null check (step_type in ('email', 'task', 'call')),
  delay_days integer not null default 0 check (delay_days >= 0),
  subject text,
  body text,
  task_text text,
  template_id uuid references public.sequence_templates(id) on delete set null,
  variant_b_subject text,
  variant_b_body text,
  created_at timestamptz not null default now(),
  unique (sequence_id, step_order)
);

create table if not exists public.sequence_enrollments (
  id uuid primary key default gen_random_uuid(),
  sequence_id uuid not null references public.sequences(id) on delete cascade,
  lead_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  status text not null default 'active'
    check (status in ('active', 'paused', 'completed', 'replied', 'unsubscribed', 'bounced')),
  current_step integer not null default 1,
  next_send_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (sequence_id, lead_id)
);

create table if not exists public.sequence_events (
  id uuid primary key default gen_random_uuid(),
  enrollment_id uuid references public.sequence_enrollments(id) on delete cascade,
  sequence_id uuid not null references public.sequences(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  lead_id text not null,
  event_type text not null
    check (event_type in ('sent', 'opened', 'clicked', 'replied', 'bounced', 'unsubscribed', 'task_created', 'skipped')),
  variant text check (variant in ('A', 'B')),
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.sequence_templates (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  subject text not null default '',
  body text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.triage_archive (
  lead_id text not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (char_length(btrim(reason)) between 1 and 500),
  archived_at timestamptz not null default now(),
  primary key (lead_id, user_id)
);

create index if not exists sequences_user_updated_idx
  on public.sequences(user_id, updated_at desc);
create index if not exists sequence_steps_sequence_order_idx
  on public.sequence_steps(sequence_id, step_order);
create index if not exists sequence_enrollments_sequence_status_idx
  on public.sequence_enrollments(sequence_id, status);
create index if not exists sequence_enrollments_due_idx
  on public.sequence_enrollments(status, next_send_at)
  where status = 'active';
create index if not exists sequence_events_sequence_created_idx
  on public.sequence_events(sequence_id, created_at desc);
create index if not exists sequence_events_enrollment_idx
  on public.sequence_events(enrollment_id, created_at desc);
create index if not exists sequence_templates_user_idx
  on public.sequence_templates(user_id, updated_at desc);

-- Per-deal probability override on the deals store (lead_outcomes).
-- Only added when the table exists: lead_outcomes has no DDL in this repo.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'public' and table_name = 'lead_outcomes') then
    alter table public.lead_outcomes
      add column if not exists probability numeric(5, 2) check (probability is null or (probability between 0 and 100));
  end if;
end $$;

alter table public.sequences enable row level security;
alter table public.sequence_steps enable row level security;
alter table public.sequence_enrollments enable row level security;
alter table public.sequence_events enable row level security;
alter table public.sequence_templates enable row level security;
alter table public.triage_archive enable row level security;

-- Sequences: a user may only touch their own rows.
drop policy if exists sequences_owner_access on public.sequences;
create policy sequences_owner_access
  on public.sequences
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Steps: ownership through the parent sequence.
drop policy if exists sequence_steps_owner_access on public.sequence_steps;
create policy sequence_steps_owner_access
  on public.sequence_steps
  for all to authenticated
  using (
    exists (
      select 1 from public.sequences s
      where s.id = sequence_steps.sequence_id
        and s.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.sequences s
      where s.id = sequence_steps.sequence_id
        and s.user_id = (select auth.uid())
    )
  );

-- Enrollments: ownership through the parent sequence.
drop policy if exists sequence_enrollments_owner_access on public.sequence_enrollments;
create policy sequence_enrollments_owner_access
  on public.sequence_enrollments
  for all to authenticated
  using (
    exists (
      select 1 from public.sequences s
      where s.id = sequence_enrollments.sequence_id
        and s.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.sequences s
      where s.id = sequence_enrollments.sequence_id
        and s.user_id = (select auth.uid())
    )
  );

-- Events: a user may only touch their own rows.
drop policy if exists sequence_events_owner_access on public.sequence_events;
create policy sequence_events_owner_access
  on public.sequence_events
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Templates: a user may only touch their own rows.
drop policy if exists sequence_templates_owner_access on public.sequence_templates;
create policy sequence_templates_owner_access
  on public.sequence_templates
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Triage archive: a user may only touch their own rows.
drop policy if exists triage_archive_owner_access on public.triage_archive;
create policy triage_archive_owner_access
  on public.triage_archive
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.sequences to authenticated;
grant select, insert, update, delete on public.sequence_steps to authenticated;
grant select, insert, update, delete on public.sequence_enrollments to authenticated;
grant select, insert, update, delete on public.sequence_events to authenticated;
grant select, insert, update, delete on public.sequence_templates to authenticated;
grant select, insert, update, delete on public.triage_archive to authenticated;
grant all on public.sequences to service_role;
grant all on public.sequence_steps to service_role;
grant all on public.sequence_enrollments to service_role;
grant all on public.sequence_events to service_role;
grant all on public.sequence_templates to service_role;
grant all on public.triage_archive to service_role;

commit;
