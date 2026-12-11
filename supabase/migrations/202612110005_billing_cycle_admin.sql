begin;

-- Billing cycle + admin revamp (Wilson, 11 Dec 2026). Additive/defensive:
-- no rows deleted, safe to re-run. Code tolerates the pre-migration schema.

-- Admin audit trail (manual billing/pilot actions, form handling).
create table if not exists public.admin_audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_email text not null,
  workspace_id uuid references public.workspaces(id) on delete set null,
  action text not null,
  detail text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
alter table public.admin_audit_log enable row level security;

-- Subscription admin/pilot bookkeeping.
alter table public.workspace_subscriptions
  add column if not exists suspended_at timestamptz,
  add column if not exists comp_until timestamptz,
  add column if not exists pilot_granted_by text,
  add column if not exists pilot_granted_at timestamptz,
  add column if not exists admin_note text;

-- Site form submissions: handling status for the admin inbox.
alter table public.sales_inquiries
  add column if not exists status text not null default 'new',
  add column if not exists handled_by text,
  add column if not exists handled_at timestamptz;

-- Allow an email reminder and an STK prompt at the same offset.
alter table public.billing_reminders
  drop constraint if exists billing_reminders_workspace_id_period_end_offset_days_key;
create unique index if not exists billing_reminders_unique_idx
  on public.billing_reminders (workspace_id, period_end, offset_days, channel);

commit;
