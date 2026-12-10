begin;

-- Phase 1 §3.3/§3.4: prospect lists and saved searches.
-- Lists are per-user in Phase 1 (plan §3.3/§3.4, open question 5).
-- workspace_id on prospect_lists is nullable and unused in Phase 1; it is
-- included only so a future workspace-sharing decision does not need a
-- second schema change. No existing table is changed and no data is deleted.

create table if not exists public.prospect_lists (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  description text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.prospect_list_members (
  list_id uuid not null references public.prospect_lists(id) on delete cascade,
  lead_id text not null,
  added_at timestamptz not null default now(),
  primary key (list_id, lead_id)
);

create table if not exists public.saved_searches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  query text not null default '',
  filters jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists prospect_lists_user_updated_idx
  on public.prospect_lists(user_id, updated_at desc);

create index if not exists prospect_list_members_lead_idx
  on public.prospect_list_members(lead_id);

create index if not exists saved_searches_user_updated_idx
  on public.saved_searches(user_id, updated_at desc);

alter table public.prospect_lists enable row level security;
alter table public.prospect_list_members enable row level security;
alter table public.saved_searches enable row level security;

-- Lists: a user may only touch their own rows.
drop policy if exists prospect_lists_owner_access on public.prospect_lists;
create policy prospect_lists_owner_access
  on public.prospect_lists
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Memberships: a user may only touch memberships of their own lists.
-- (lead_id is the saved prospect's lead id; it carries no user of its own,
-- so ownership is checked through the parent list.)
drop policy if exists prospect_list_members_owner_access on public.prospect_list_members;
create policy prospect_list_members_owner_access
  on public.prospect_list_members
  for all to authenticated
  using (
    exists (
      select 1 from public.prospect_lists list
      where list.id = prospect_list_members.list_id
        and list.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.prospect_lists list
      where list.id = prospect_list_members.list_id
        and list.user_id = (select auth.uid())
    )
  );

-- Saved searches: a user may only touch their own rows.
drop policy if exists saved_searches_owner_access on public.saved_searches;
create policy saved_searches_owner_access
  on public.saved_searches
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

grant select, insert, update, delete on public.prospect_lists to authenticated;
grant select, insert, update, delete on public.prospect_list_members to authenticated;
grant select, insert, update, delete on public.saved_searches to authenticated;
grant all on public.prospect_lists to service_role;
grant all on public.prospect_list_members to service_role;
grant all on public.saved_searches to service_role;

commit;
