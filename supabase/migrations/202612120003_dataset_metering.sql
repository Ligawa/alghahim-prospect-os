-- Security PR-B (12 Dec 2026): dataset reveal/export metering.
-- Atomic, fail-closed usage claims + distinct-record reveal ledger.
-- Additive and safe to re-run. Apply BEFORE/WITH the PR-B merge:
-- claimUsage fails closed until claim_usage exists, so search/reveal
-- pause rather than fall open if this is skipped.

alter table public.usage_counters
  add column if not exists quantity integer not null default 1 check (quantity > 0);

create table if not exists public.dataset_reveals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  user_id uuid not null,
  place_id text not null,
  created_at timestamptz not null default now(),
  unique (workspace_id, place_id)
);
create index if not exists dataset_reveals_workspace_created_idx
  on public.dataset_reveals (workspace_id, created_at desc);
alter table public.dataset_reveals enable row level security;
-- No policies: service-role only.

-- Atomically claim p_quantity of p_metric within the rolling window.
-- Advisory xact lock serialises claims per workspace+metric, so parallel
-- requests cannot race past the limit. Returns {allowed, used}.
create or replace function public.claim_usage(
  p_workspace_id uuid,
  p_metric text,
  p_quantity integer,
  p_limit integer,
  p_window_days integer
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_used integer;
begin
  if p_quantity is null or p_quantity < 1 or p_limit is null or p_limit < 0 then
    return jsonb_build_object('allowed', false, 'used', coalesce(p_limit, 0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_workspace_id::text || ':' || p_metric, 0));
  select coalesce(sum(quantity), 0)::integer into v_used
  from public.usage_counters
  where workspace_id = p_workspace_id
    and metric = p_metric
    and created_at >= now() - make_interval(days => greatest(p_window_days, 1));
  if v_used + p_quantity > p_limit then
    return jsonb_build_object('allowed', false, 'used', v_used);
  end if;
  insert into public.usage_counters (workspace_id, metric, quantity)
  values (p_workspace_id, p_metric, p_quantity);
  return jsonb_build_object('allowed', true, 'used', v_used + p_quantity);
end;
$$;
revoke all on function public.claim_usage(uuid, text, integer, integer, integer) from public, anon, authenticated;
