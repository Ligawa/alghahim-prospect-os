begin;

-- Admin user/workspace lifecycle (Wilson, 16 Dec 2026).
-- FILE ONLY until Wilson separately approves applying it live.
-- Additive/defensive, safe to re-run, no rows deleted or rewritten.
-- Deploy order: apply this migration BEFORE relying on workspace
-- suspend/delete (the API returns 503 until these columns exist).
-- User soft-delete does not depend on it: it uses auth app_metadata
-- (account_status/deleted_at) + an Auth ban, and only mirrors into
-- profiles when these columns are present.
--
-- Soft-delete preserves billing_transactions, workspace_subscriptions,
-- workspace_members, workspace_audit_events and admin_audit_log.

alter table public.workspaces
  add column if not exists status text not null default 'active',
  add column if not exists suspended_at timestamptz,
  add column if not exists suspended_by uuid,
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid,
  add column if not exists lifecycle_reason text;

-- Add the status check only if it is not already there (re-runnable).
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workspaces_status_check'
      and conrelid = 'public.workspaces'::regclass
  ) then
    alter table public.workspaces
      add constraint workspaces_status_check
      check (status in ('active', 'suspended', 'deleted'));
  end if;
end $$;

create index if not exists workspaces_status_idx
  on public.workspaces (status) where status <> 'active';

alter table public.profiles
  add column if not exists account_status text not null default 'active',
  add column if not exists deleted_at timestamptz,
  add column if not exists deleted_by uuid;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'profiles_account_status_check'
      and conrelid = 'public.profiles'::regclass
  ) then
    alter table public.profiles
      add constraint profiles_account_status_check
      check (account_status in ('active', 'inactive', 'deleted'));
  end if;
end $$;

comment on column public.workspaces.status is
  'Admin lifecycle: active | suspended | deleted (soft-delete). Suspended/deleted block member access via authorizeWorkspace; billing/audit rows are preserved.';
comment on column public.profiles.account_status is
  'Admin lifecycle mirror: active | inactive | deleted. Source of truth is auth app_metadata + Auth ban; login shows "account is inactive, contact admin".';

commit;
