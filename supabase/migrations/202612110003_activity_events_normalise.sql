begin;

-- Activity chart round 2 (11 Dec 2026): `activity_events` was created
-- outside the migrations (v0 era) and its live shape is not recorded
-- anywhere in the repo. After PR #42 every writer (stage move,
-- contact save, booking, form, sequence send, task create) fires
-- through the service client with `leads.id` + `details.actor_id`,
-- and the dashboard reads by actor and by saved prospect — yet the
-- chart and record timeline stayed empty live. The inserts are being
-- rejected (or landing with a null created_at) by some property of
-- the live table: a check constraint on event_type predating current
-- types, a NOT NULL user_id/workspace_id, no created_at default, an
-- FK on lead_id, or missing grants.
--
-- FILE ONLY until Wilson approves applying it. This migration
-- normalises the table to the shape the code writes, whatever it
-- currently is, without deleting any rows:
--   * creates the table if it somehow does not exist;
--   * adds any missing columns (id, lead_id, event_type, details,
--     user_id, workspace_id, created_at) and a created_at default;
--   * backfills null created_at / details so existing rows count;
--   * drops check constraints on event_type and any FK on lead_id
--     (an activity log must never reject the action it records;
--     events key by leads.id and reads also match saved_leads.id);
--   * grants select/insert/update/delete to authenticated and
--     service_role, enables RLS, and adds an authenticated policy
--     scoped to the actor / the user's own saved prospects.
-- The application writer (lib/activity-events.ts) adapts to the
-- pre-migration shape as far as it can and reports failures; after
-- this migration it takes the first, plain path.

create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  lead_id text not null,
  event_type text not null,
  details jsonb not null default '{}'::jsonb,
  user_id uuid,
  workspace_id uuid,
  created_at timestamptz not null default now()
);

alter table public.activity_events add column if not exists id uuid default gen_random_uuid();
alter table public.activity_events add column if not exists lead_id text;
alter table public.activity_events add column if not exists event_type text;
alter table public.activity_events add column if not exists details jsonb default '{}'::jsonb;
alter table public.activity_events add column if not exists user_id uuid;
alter table public.activity_events add column if not exists workspace_id uuid;
alter table public.activity_events add column if not exists created_at timestamptz default now();

alter table public.activity_events alter column created_at set default now();
alter table public.activity_events alter column details set default '{}'::jsonb;

update public.activity_events set created_at = now() where created_at is null;
update public.activity_events set details = '{}'::jsonb where details is null;
update public.activity_events
  set user_id = (details ->> 'actor_id')::uuid
  where user_id is null
    and details ->> 'actor_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';

-- Drop check constraints that mention event_type and any foreign key
-- on lead_id, whatever they are named live.
do $$
declare
  con record;
begin
  for con in
    select c.conname, c.contype
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'activity_events'
      and (
        (c.contype = 'c' and pg_get_constraintdef(c.oid) ilike '%event_type%')
        or (c.contype = 'f' and pg_get_constraintdef(c.oid) ilike '%lead_id%')
      )
  loop
    execute format('alter table public.activity_events drop constraint %I', con.conname);
  end loop;
end $$;

create index if not exists activity_events_lead_created_idx
  on public.activity_events (lead_id, created_at desc);
create index if not exists activity_events_created_idx
  on public.activity_events (created_at desc);

alter table public.activity_events enable row level security;

drop policy if exists activity_events_authenticated_access on public.activity_events;
create policy activity_events_authenticated_access
  on public.activity_events
  for all to authenticated
  using (
    user_id = (select auth.uid())
    or details ->> 'actor_id' = (select auth.uid())::text
    or exists (
      select 1 from public.saved_leads sl
      where sl.user_id = (select auth.uid())
        and (sl.lead_id::text = activity_events.lead_id::text or sl.id::text = activity_events.lead_id::text)
    )
  )
  with check (
    user_id = (select auth.uid())
    or details ->> 'actor_id' = (select auth.uid())::text
    or exists (
      select 1 from public.saved_leads sl
      where sl.user_id = (select auth.uid())
        and (sl.lead_id::text = activity_events.lead_id::text or sl.id::text = activity_events.lead_id::text)
    )
  );

grant select, insert, update, delete on public.activity_events to authenticated;
grant all on public.activity_events to service_role;

commit;
