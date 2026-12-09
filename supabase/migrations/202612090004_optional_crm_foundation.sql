begin;

alter table public.workspaces
  add column if not exists crm_enabled boolean not null default true;

create table if not exists public.crm_companies (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  source_lead_id text,
  name text not null check (char_length(btrim(name)) between 1 and 200),
  industry text,
  location text,
  website text,
  phone text,
  emails text[] not null default '{}'::text[],
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create unique index if not exists crm_companies_workspace_source_lead_idx
  on public.crm_companies(workspace_id, source_lead_id)
  where source_lead_id is not null;

create table if not exists public.crm_contacts (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null,
  name text not null check (char_length(btrim(name)) between 1 and 160),
  job_title text,
  email text,
  email_verified boolean not null default false,
  phone text,
  notes text,
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id)
    references public.crm_companies(workspace_id, id)
);

create table if not exists public.crm_deals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null,
  contact_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  stage text not null default 'new'
    check (stage in ('new', 'contacted', 'qualified', 'proposal', 'negotiation', 'won', 'lost')),
  deal_value numeric(14, 2) not null default 0 check (deal_value >= 0),
  probability numeric(5, 2) not null default 0 check (probability between 0 and 100),
  close_date date,
  owner_id uuid references auth.users(id) on delete set null,
  next_action text,
  next_action_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id)
    references public.crm_companies(workspace_id, id),
  foreign key (workspace_id, contact_id)
    references public.crm_contacts(workspace_id, id)
);

create table if not exists public.crm_tickets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid not null,
  contact_id uuid,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text,
  status text not null default 'open'
    check (status in ('open', 'in_progress', 'waiting', 'resolved')),
  priority text not null default 'normal'
    check (priority in ('low', 'normal', 'high', 'urgent')),
  owner_id uuid references auth.users(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id),
  foreign key (workspace_id, company_id)
    references public.crm_companies(workspace_id, id),
  foreign key (workspace_id, contact_id)
    references public.crm_contacts(workspace_id, id)
);

create table if not exists public.crm_activities (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  company_id uuid,
  contact_id uuid,
  deal_id uuid,
  ticket_id uuid,
  event_type text not null check (char_length(btrim(event_type)) between 1 and 64),
  summary text not null check (char_length(btrim(summary)) between 1 and 500),
  body text,
  occurred_at timestamptz not null default now(),
  created_by uuid references auth.users(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  check (num_nonnulls(company_id, contact_id, deal_id, ticket_id) > 0),
  foreign key (workspace_id, company_id)
    references public.crm_companies(workspace_id, id),
  foreign key (workspace_id, contact_id)
    references public.crm_contacts(workspace_id, id),
  foreign key (workspace_id, deal_id)
    references public.crm_deals(workspace_id, id),
  foreign key (workspace_id, ticket_id)
    references public.crm_tickets(workspace_id, id)
);

create index if not exists crm_companies_workspace_name_idx
  on public.crm_companies(workspace_id, lower(name));
create index if not exists crm_contacts_workspace_company_idx
  on public.crm_contacts(workspace_id, company_id);
create index if not exists crm_deals_workspace_stage_idx
  on public.crm_deals(workspace_id, stage, close_date);
create index if not exists crm_tickets_workspace_status_idx
  on public.crm_tickets(workspace_id, status, priority);
create index if not exists crm_activities_workspace_time_idx
  on public.crm_activities(workspace_id, occurred_at desc);

do $$
declare
  table_name text;
begin
  foreach table_name in array array['crm_companies', 'crm_contacts', 'crm_deals', 'crm_tickets', 'crm_activities']
  loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('drop policy if exists %I on public.%I', table_name || '_workspace_member_access', table_name);
    execute format(
      'create policy %I on public.%I for all to authenticated using (exists (select 1 from public.workspace_members wm where wm.workspace_id = %I.workspace_id and wm.user_id = (select auth.uid()))) with check (exists (select 1 from public.workspace_members wm where wm.workspace_id = %I.workspace_id and wm.user_id = (select auth.uid())))',
      table_name || '_workspace_member_access',
      table_name,
      table_name,
      table_name
    );
    execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
    execute format('grant all on public.%I to service_role', table_name);
  end loop;
end
$$;

commit;
