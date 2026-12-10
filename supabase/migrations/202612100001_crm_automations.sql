begin;

create table if not exists public.crm_automation_rules (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 100),
  trigger_event text not null check (trigger_event in ('ticket_created')),
  action_type text not null check (action_type in ('create_follow_up_task')),
  config jsonb not null default '{}'::jsonb,
  enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, id)
);

create index if not exists crm_automation_rules_workspace_enabled_idx
  on public.crm_automation_rules(workspace_id, enabled, trigger_event);

drop index if exists public.crm_companies_workspace_source_lead_idx;
create unique index if not exists crm_companies_workspace_source_lead_idx
  on public.crm_companies(workspace_id, source_lead_id);

insert into public.crm_companies (
  workspace_id, source_lead_id, name, industry, location, website, phone, emails, owner_id, created_by
)
select distinct on (wm.workspace_id, saved.lead_id)
  wm.workspace_id,
  saved.lead_id,
  saved.company,
  saved.industry,
  saved.location,
  saved.website,
  saved.phone,
  coalesce(saved.emails, '{}'::text[]),
  wm.user_id,
  wm.user_id
from public.workspace_members wm
join public.saved_leads saved on saved.user_id = wm.user_id
where saved.lead_id is not null
  and saved.company is not null
order by wm.workspace_id, saved.lead_id, saved.updated_at desc
on conflict (workspace_id, source_lead_id)
do update set
  name = excluded.name,
  industry = excluded.industry,
  location = excluded.location,
  website = excluded.website,
  phone = excluded.phone,
  emails = excluded.emails,
  updated_at = now();

alter table public.crm_automation_rules enable row level security;
drop policy if exists crm_automation_rules_workspace_member_access on public.crm_automation_rules;
create policy crm_automation_rules_workspace_member_access
  on public.crm_automation_rules
  for all to authenticated
  using (
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = crm_automation_rules.workspace_id
        and wm.user_id = (select auth.uid())
    )
  )
  with check (
    exists (
      select 1 from public.workspace_members wm
      where wm.workspace_id = crm_automation_rules.workspace_id
        and wm.user_id = (select auth.uid())
    )
  );
grant select, insert, update, delete on public.crm_automation_rules to authenticated;
grant all on public.crm_automation_rules to service_role;

commit;
