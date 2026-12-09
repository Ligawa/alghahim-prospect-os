create table if not exists public.crm_calendar_events (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  created_by uuid not null references auth.users(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  description text,
  event_type text not null default 'meeting' check (event_type in ('meeting', 'call', 'follow_up', 'other')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  created_at timestamptz not null default now(),
  check (ends_at > starts_at)
);

create index if not exists crm_calendar_events_workspace_start_idx
  on public.crm_calendar_events(workspace_id, starts_at);

alter table public.crm_calendar_events enable row level security;

drop policy if exists crm_calendar_events_member_access on public.crm_calendar_events;
create policy crm_calendar_events_member_access
  on public.crm_calendar_events for all to authenticated
  using (exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = crm_calendar_events.workspace_id
      and wm.user_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = crm_calendar_events.workspace_id
      and wm.user_id = (select auth.uid())
  ));

create table if not exists public.workspace_documents (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  file_name text not null check (char_length(file_name) between 1 and 255),
  object_path text not null unique,
  content_type text not null,
  file_size bigint not null check (file_size > 0),
  created_at timestamptz not null default now()
);

create index if not exists workspace_documents_workspace_created_idx
  on public.workspace_documents(workspace_id, created_at desc);

alter table public.workspace_documents enable row level security;

drop policy if exists workspace_documents_member_read on public.workspace_documents;
create policy workspace_documents_member_read
  on public.workspace_documents for select to authenticated
  using (exists (
    select 1 from public.workspace_members wm
    where wm.workspace_id = workspace_documents.workspace_id
      and wm.user_id = (select auth.uid())
  ));

drop policy if exists workspace_documents_member_upload on public.workspace_documents;
create policy workspace_documents_member_upload
  on public.workspace_documents for insert to authenticated
  with check (
    uploaded_by = (select auth.uid())
    and exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_documents.workspace_id
        and wm.user_id = (select auth.uid())
    )
  );

drop policy if exists workspace_documents_uploader_or_admin_delete on public.workspace_documents;
create policy workspace_documents_uploader_or_admin_delete
  on public.workspace_documents for delete to authenticated
  using (
    uploaded_by = (select auth.uid())
    or exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_documents.workspace_id
        and wm.user_id = (select auth.uid())
        and wm.role in ('workspace_admin', 'workspace_owner', 'admin', 'owner')
    )
  );

create table if not exists public.workspace_oauth_connections (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  provider text not null check (provider in ('google', 'microsoft')),
  external_id text not null,
  external_email text not null,
  display_name text,
  access_token_encrypted text not null,
  refresh_token_encrypted text,
  token_expires_at timestamptz,
  scopes text[] not null default '{}',
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id, provider)
);

alter table public.workspace_oauth_connections enable row level security;
revoke all on public.workspace_oauth_connections from anon, authenticated;
grant all on public.workspace_oauth_connections to service_role;

drop policy if exists workspace_oauth_connections_member_access on public.workspace_oauth_connections;
create policy workspace_oauth_connections_member_access
  on public.workspace_oauth_connections for all to authenticated
  using (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_oauth_connections.workspace_id
        and wm.user_id = (select auth.uid())
    )
  )
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = workspace_oauth_connections.workspace_id
        and wm.user_id = (select auth.uid())
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'workspace-documents',
  'workspace-documents',
  false,
  15728640,
  array[
    'application/pdf',
    'text/plain',
    'text/csv',
    'image/png',
    'image/jpeg',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
