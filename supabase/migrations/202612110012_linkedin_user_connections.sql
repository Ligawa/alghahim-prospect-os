-- Per-user LinkedIn connections (Wilson, 11 Dec 2026).
-- FILE-ONLY until Wilson applies it: the app reports
-- migration_required while this table is missing.
-- Tokens are AES-256-GCM encrypted app-side, service-role only,
-- never exposed to the client. One row per user per workspace.

create table if not exists public.user_linkedin_connections (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  external_id text not null,
  display_name text,
  email text,
  picture_url text,
  access_token_encrypted text not null,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists user_linkedin_connections_workspace_idx
  on public.user_linkedin_connections (workspace_id);
create index if not exists user_linkedin_connections_user_idx
  on public.user_linkedin_connections (user_id);

alter table public.user_linkedin_connections enable row level security;

revoke all on public.user_linkedin_connections from anon, authenticated;
grant all on public.user_linkedin_connections to service_role;
