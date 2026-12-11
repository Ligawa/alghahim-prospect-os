-- Self-serve onboarding progress (Wilson, 11 Dec 2026).
-- FILE-ONLY until Wilson applies it: the app falls back to local
-- storage while this table is missing, so merging first is safe.
-- One row per user per workspace; state holds manual ticks, sample
-- data choice, dismissal and completion time (validated app-side).

create table if not exists public.onboarding_progress (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists onboarding_progress_workspace_idx
  on public.onboarding_progress (workspace_id);

alter table public.onboarding_progress enable row level security;

-- App access goes through the service role after workspace
-- authorisation; no direct anon/authenticated access.
revoke all on public.onboarding_progress from anon, authenticated;
grant all on public.onboarding_progress to service_role;
