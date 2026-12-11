-- Per-user Google + Outlook calendar + iCal feeds (Wilson, 11 Dec 2026).
-- FILE-ONLY until Wilson applies it: the app reports
-- migration_required while these tables are missing.
-- Tokens and feed URLs are AES-256-GCM encrypted app-side,
-- service-role only, never exposed to the client.
-- Gmail receiving stays gated: gmail_reply_watches is architecture
-- only until restricted-scope + CASA approval; no scope is requested.

create table if not exists public.user_google_connections (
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

create table if not exists public.user_outlook_connections (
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

create table if not exists public.user_ical_feeds (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  name text not null default 'Calendar feed',
  feed_url_encrypted text not null,
  enabled boolean not null default true,
  last_checked_at timestamptz,
  last_event_count integer,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.gmail_reply_watches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null,
  email text not null,
  history_id text,
  watch_expires_at timestamptz,
  status text not null default 'setup_required',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, user_id)
);

create index if not exists user_google_connections_workspace_idx on public.user_google_connections (workspace_id);
create index if not exists user_google_connections_user_idx on public.user_google_connections (user_id);
create index if not exists user_outlook_connections_workspace_idx on public.user_outlook_connections (workspace_id);
create index if not exists user_outlook_connections_user_idx on public.user_outlook_connections (user_id);
create index if not exists user_ical_feeds_workspace_user_idx on public.user_ical_feeds (workspace_id, user_id);
create index if not exists gmail_reply_watches_email_idx on public.gmail_reply_watches (email);

alter table public.user_google_connections enable row level security;
alter table public.user_outlook_connections enable row level security;
alter table public.user_ical_feeds enable row level security;
alter table public.gmail_reply_watches enable row level security;

revoke all on public.user_google_connections from anon, authenticated;
revoke all on public.user_outlook_connections from anon, authenticated;
revoke all on public.user_ical_feeds from anon, authenticated;
revoke all on public.gmail_reply_watches from anon, authenticated;
grant all on public.user_google_connections to service_role;
grant all on public.user_outlook_connections to service_role;
grant all on public.user_ical_feeds to service_role;
grant all on public.gmail_reply_watches to service_role;
