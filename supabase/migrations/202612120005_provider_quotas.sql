-- Security PR-D (12 Dec 2026): paid-provider quotas, import cap,
-- PayHero callback hardening, atomic promo claims.
-- Apply BEFORE/WITH the PR-D merge: provider claims fail closed, so
-- AI/Hunter/Twilio/SMS/import/STK/voice pause rather than fall open
-- if this is skipped. Also set PAYHERO_CALLBACK_SECRET in Vercel
-- (all environments) — callbacks are refused without it; status
-- polling/reconciliation still activates verified payments.
-- Additive / re-runnable except the two dedupe steps noted inline.

-- 1. Provider result cache (Hunter 30d, AI draft 7d). Service-role only.
create table if not exists public.provider_cache (
  cache_key text primary key,
  provider text not null,
  payload jsonb not null,
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists provider_cache_expires_idx
  on public.provider_cache (expires_at);
alter table public.provider_cache enable row level security;
revoke all on public.provider_cache from anon, authenticated;
grant all on public.provider_cache to service_role;

-- 2. Durable public-provider usage (ElevenLabs voice sessions).
-- Buckets are SHA-256 hashes (IP) or a hashed global bucket; no raw IPs.
create table if not exists public.public_usage_counters (
  id uuid primary key default gen_random_uuid(),
  bucket_hash text not null,
  metric text not null,
  quantity integer not null default 1 check (quantity > 0),
  created_at timestamptz not null default now()
);
create index if not exists public_usage_bucket_metric_created_idx
  on public.public_usage_counters (bucket_hash, metric, created_at desc);
alter table public.public_usage_counters enable row level security;
revoke all on public.public_usage_counters from anon, authenticated;
grant all on public.public_usage_counters to service_role;

create or replace function public.claim_public_usage(
  p_bucket_hash text,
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
  if p_bucket_hash is null or length(p_bucket_hash) < 16
     or p_quantity is null or p_quantity < 1
     or p_limit is null or p_limit < 0 then
    return jsonb_build_object('allowed', false, 'used', coalesce(p_limit, 0));
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_bucket_hash || ':' || p_metric, 0));
  select coalesce(sum(quantity), 0)::integer into v_used
  from public.public_usage_counters
  where bucket_hash = p_bucket_hash
    and metric = p_metric
    and created_at >= now() - make_interval(days => greatest(p_window_days, 1));
  if v_used + p_quantity > p_limit then
    return jsonb_build_object('allowed', false, 'used', v_used);
  end if;
  insert into public.public_usage_counters (bucket_hash, metric, quantity)
  values (p_bucket_hash, p_metric, p_quantity);
  return jsonb_build_object('allowed', true, 'used', v_used + p_quantity);
end;
$$;
revoke all on function public.claim_public_usage(text, text, integer, integer, integer)
  from public, anon, authenticated;

-- 3. Backfill SMS usage so the atomic sms_sends claim starts from the
-- real last-30-days count instead of resetting everyone's allowance.
-- Guarded: runs only while no sms_sends claims exist yet.
insert into public.usage_counters (workspace_id, metric, quantity, created_at)
select workspace_id, 'sms_sends', 1, created_at
from public.sms_messages
where status <> 'sending_failed'
  and created_at >= now() - interval '30 days'
  and not exists (
    select 1 from public.usage_counters where metric = 'sms_sends'
  );

-- 4. Atomic promo claim: lock the code, re-check active/expiry/
-- max_uses, one redemption per workspace per code, increment and
-- insert the redemption in one transaction.
-- Dedupe step: removes later duplicate redemptions for the same
-- (code, workspace), keeping the earliest, so the unique index below
-- can be created. Uses_count is not rewritten.
delete from public.promo_redemptions later
using public.promo_redemptions earlier
where later.promo_code_id = earlier.promo_code_id
  and later.workspace_id is not null
  and later.workspace_id = earlier.workspace_id
  and (later.created_at > earlier.created_at
       or (later.created_at = earlier.created_at and later.id > earlier.id));

create unique index if not exists promo_redemptions_code_workspace_idx
  on public.promo_redemptions (promo_code_id, workspace_id)
  where workspace_id is not null;

create or replace function public.claim_promo_code(
  p_code text,
  p_workspace_id uuid,
  p_user_id uuid,
  p_transaction_reference text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_promo public.promo_codes%rowtype;
  v_redemption_id uuid;
begin
  select * into v_promo
  from public.promo_codes
  where code = p_code
  for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'That promo code is not valid.');
  end if;
  if not v_promo.active then
    return jsonb_build_object('ok', false, 'error', 'That promo code is no longer active.');
  end if;
  if v_promo.expires_at is not null and v_promo.expires_at <= now() then
    return jsonb_build_object('ok', false, 'error', 'That promo code has expired.');
  end if;
  if v_promo.max_uses is not null and v_promo.uses_count >= v_promo.max_uses then
    return jsonb_build_object('ok', false, 'error', 'That promo code has reached its usage limit.');
  end if;
  if exists (
    select 1 from public.promo_redemptions
    where promo_code_id = v_promo.id and workspace_id = p_workspace_id
  ) then
    return jsonb_build_object('ok', false, 'error', 'That promo code has already been used for this workspace.');
  end if;
  update public.promo_codes
  set uses_count = uses_count + 1, updated_at = now()
  where id = v_promo.id
  returning * into v_promo;
  insert into public.promo_redemptions
    (promo_code_id, code, workspace_id, user_id, transaction_reference, discount_percent)
  values
    (v_promo.id, v_promo.code, p_workspace_id, p_user_id, p_transaction_reference, v_promo.discount_percent)
  returning id into v_redemption_id;
  return jsonb_build_object(
    'ok', true,
    'redemption_id', v_redemption_id,
    'promo', jsonb_build_object(
      'id', v_promo.id, 'code', v_promo.code,
      'discount_percent', v_promo.discount_percent,
      'max_uses', v_promo.max_uses, 'uses_count', v_promo.uses_count,
      'expires_at', v_promo.expires_at, 'active', v_promo.active
    )
  );
end;
$$;
revoke all on function public.claim_promo_code(text, uuid, uuid, text)
  from public, anon, authenticated;

-- Release a claim whose payment never started. Only releases while
-- the linked transaction (if any) has not succeeded.
create or replace function public.release_promo_claim(p_redemption_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_redemption public.promo_redemptions%rowtype;
begin
  select * into v_redemption
  from public.promo_redemptions
  where id = p_redemption_id
  for update;
  if not found then return false; end if;
  if v_redemption.transaction_reference is not null and exists (
    select 1 from public.billing_transactions
    where reference = v_redemption.transaction_reference and status = 'success'
  ) then
    return false;
  end if;
  update public.promo_codes
  set uses_count = greatest(uses_count - 1, 0), updated_at = now()
  where id = v_redemption.promo_code_id;
  delete from public.promo_redemptions where id = p_redemption_id;
  return true;
end;
$$;
revoke all on function public.release_promo_claim(uuid)
  from public, anon, authenticated;

-- 5. One live PayHero prompt per workspace, enforced in the database
-- (the app check raced). Dedupe step: older duplicate pending intents
-- are expired, keeping the newest per workspace.
update public.billing_transactions older
set status = 'expired', updated_at = now()
from public.billing_transactions newer
where older.provider = 'payhero' and newer.provider = 'payhero'
  and older.status = 'pending' and newer.status = 'pending'
  and older.workspace_id = newer.workspace_id
  and (older.created_at < newer.created_at
       or (older.created_at = newer.created_at and older.reference < newer.reference));

create unique index if not exists billing_transactions_one_pending_payhero_idx
  on public.billing_transactions (workspace_id)
  where provider = 'payhero' and status = 'pending';

-- 6. Indexed import dedupe lookups on the user's own saved leads.
create index if not exists saved_leads_user_place_idx
  on public.saved_leads (user_id, place_id);
create index if not exists saved_leads_user_phone_idx
  on public.saved_leads (user_id, phone);
create index if not exists saved_leads_user_company_idx
  on public.saved_leads (user_id, company);
create index if not exists saved_leads_emails_gin_idx
  on public.saved_leads using gin (emails);
