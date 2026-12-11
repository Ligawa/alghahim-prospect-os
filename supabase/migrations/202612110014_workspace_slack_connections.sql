-- Workspace Slack connections (Wilson, 11 Dec 2026). Additive, service-role only.
create table if not exists public.workspace_slack_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null unique references public.workspaces (id) on delete cascade,
  connected_by uuid not null,
  team_id text not null,
  team_name text,
  bot_user_id text,
  access_token_encrypted text not null,
  channel_id text,
  channel_name text,
  scopes text[] not null default '{}',
  alerts jsonb not null default '{"lead":true,"booking":true,"payment":true,"ticket":true}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.workspace_slack_connections enable row level security;
revoke all on public.workspace_slack_connections from anon, authenticated;
grant all on public.workspace_slack_connections to service_role;
