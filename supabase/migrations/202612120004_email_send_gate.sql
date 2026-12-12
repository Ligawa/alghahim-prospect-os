-- Security PR-C (12 Dec 2026): one email send gate.
-- Apply BEFORE/WITH the PR-C merge: the gate fails closed, so outreach
-- email pauses rather than falling open if this is skipped.
-- Additive / re-runnable.

-- 1. Suppression scoping: manual entries bind only their workspace
--    (no cross-workspace poisoning); unsubscribe/bounce/complaint are
--    global system records.
alter table public.outreach_suppressions
  add column if not exists scope text not null default 'workspace'
    check (scope in ('workspace', 'global')),
  add column if not exists source text not null default 'manual';

update public.outreach_suppressions
set scope = 'global', source = 'system'
where reason ilike '%unsubscrib%' or reason ilike '%bounce%' or reason ilike '%complaint%';

-- Replace global unique indexes with scoped ones so two workspaces can
-- each suppress the same address, and a manual entry can never block
-- another workspace.
drop index if exists public.outreach_suppressions_email_idx;
drop index if exists public.outreach_suppressions_domain_idx;
create unique index if not exists outreach_suppressions_ws_email_idx
  on public.outreach_suppressions (workspace_id, lower(email))
  where email is not null and scope = 'workspace';
create unique index if not exists outreach_suppressions_global_email_idx
  on public.outreach_suppressions (lower(email))
  where email is not null and scope = 'global';
create unique index if not exists outreach_suppressions_ws_domain_idx
  on public.outreach_suppressions (workspace_id, lower(domain))
  where domain is not null and scope = 'workspace';
create unique index if not exists outreach_suppressions_global_domain_idx
  on public.outreach_suppressions (lower(domain))
  where domain is not null and scope = 'global';
create index if not exists outreach_suppressions_email_lookup_idx
  on public.outreach_suppressions (lower(email)) where email is not null;
create index if not exists outreach_suppressions_domain_lookup_idx
  on public.outreach_suppressions (lower(domain)) where domain is not null;

-- 2. Enrollment claiming: manual + cron runs cannot double-send a step.
alter table public.sequence_enrollments
  add column if not exists processing_claim_token uuid,
  add column if not exists processing_claimed_at timestamptz;
alter table public.campaign_enrollments
  add column if not exists processing_claim_token uuid,
  add column if not exists processing_claimed_at timestamptz;

create or replace function public.claim_due_enrollment(
  p_table text,
  p_id uuid,
  p_token uuid,
  p_lease_seconds integer
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_claimed boolean := false;
begin
  if p_table not in ('sequence_enrollments', 'campaign_enrollments') then
    return false;
  end if;
  execute format(
    'update public.%I
        set processing_claim_token = $1, processing_claimed_at = now()
      where id = $2
        and status = ''active''
        and next_send_at is not null and next_send_at <= now()
        and (processing_claim_token is null
             or processing_claimed_at < now() - make_interval(secs => greatest($3, 60)))
      returning true', p_table)
    into v_claimed
    using p_token, p_id, p_lease_seconds;
  return coalesce(v_claimed, false);
end;
$$;
revoke all on function public.claim_due_enrollment(text, uuid, uuid, integer) from public, anon, authenticated;

-- 3. Provider webhook dedupe (Resend bounce/complaint).
create table if not exists public.email_webhook_events (
  id uuid primary key default gen_random_uuid(),
  provider text not null,
  provider_event_id text not null,
  event_type text not null,
  recipient text,
  created_at timestamptz not null default now(),
  unique (provider, provider_event_id)
);
alter table public.email_webhook_events enable row level security;
revoke all on public.email_webhook_events from anon, authenticated;
grant all on public.email_webhook_events to service_role;
