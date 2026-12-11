begin;

-- Admin team roles, downgrade scheduling, usage limits, profile picture
-- (Wilson, 11 Dec 2026). Additive/defensive, safe to re-run.

create table if not exists public.admin_team_members (
  user_id uuid primary key,
  email text not null,
  role text not null check (role in ('admin_manager', 'billing_manager', 'support')),
  added_by text,
  created_at timestamptz not null default now()
);
alter table public.admin_team_members enable row level security;

alter table public.workspace_subscriptions
  add column if not exists pending_plan text,
  add column if not exists pending_plan_at timestamptz,
  add column if not exists billing_period text not null default 'monthly';

create table if not exists public.usage_counters (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  metric text not null,
  created_at timestamptz not null default now()
);
create index if not exists usage_counters_workspace_metric_created_idx
  on public.usage_counters (workspace_id, metric, created_at desc);
alter table public.usage_counters enable row level security;

alter table public.profiles
  add column if not exists avatar_url text;

insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do nothing;

commit;
