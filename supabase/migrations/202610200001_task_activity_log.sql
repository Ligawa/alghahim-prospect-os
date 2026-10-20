create table if not exists public.task_activities (
  id uuid primary key default gen_random_uuid(),
  task_id uuid not null references public.tasks(id) on delete cascade,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  activity_type text not null check (activity_type in ('note','call','email_draft','email_sent','meeting','status_change','next_action')),
  body text,
  scheduled_for timestamptz,
  completed_at timestamptz,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists task_activities_task_created_idx on public.task_activities(task_id, created_at desc);
alter table public.task_activities enable row level security;
drop policy if exists task_activities_member_access on public.task_activities;
create policy task_activities_member_access on public.task_activities for all to authenticated using (
  exists (select 1 from public.tasks t where t.id = task_id and (t.created_by = (select auth.uid()) or t.assigned_to = (select auth.uid())))
) with check (
  exists (select 1 from public.tasks t where t.id = task_id and (t.created_by = (select auth.uid()) or t.assigned_to = (select auth.uid())))
);
