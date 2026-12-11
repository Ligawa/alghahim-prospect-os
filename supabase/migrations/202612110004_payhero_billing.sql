-- PayHero M-Pesa billing (11 Dec 2026).
--
-- FILE ONLY until Wilson separately approves applying it live.
-- Additive and defensive: the original billing tables were created outside
-- repo migrations, so every statement tolerates them already existing with
-- the legacy column set. Nothing is deleted; no existing row is rewritten
-- except provider backfill defaults below.

create table if not exists public.workspace_subscriptions (
  workspace_id uuid primary key references public.workspaces(id) on delete cascade,
  plan text not null default 'free',
  status text not null default 'inactive',
  current_period_end timestamptz,
  last_reference text,
  paystack_customer_code text,
  paystack_subscription_code text,
  paystack_email_token text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_transactions (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,
  workspace_id uuid references public.workspaces(id) on delete cascade,
  user_id uuid,
  plan text not null,
  amount integer not null, -- subunits (KES cents), matching legacy Paystack rows
  currency text not null default 'KES',
  status text not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.billing_webhook_events (
  event_key text primary key,
  event text not null,
  created_at timestamptz not null default now()
);

-- Subscription state for manual-renewal (no auto-recurring) billing.
alter table public.workspace_subscriptions
  add column if not exists provider text,
  add column if not exists billing_phone text,
  add column if not exists current_period_start timestamptz,
  add column if not exists trial_started_at timestamptz,
  add column if not exists trial_ends_at timestamptz,
  add column if not exists grace_ends_at timestamptz,
  add column if not exists founding_offer boolean not null default false,
  add column if not exists founding_payments_made integer not null default 0,
  add column if not exists price_lock_until timestamptz,
  add column if not exists last_payment_at timestamptz;

-- Payment intents: one row per STK prompt, with the price/period snapshot
-- taken at checkout so duplicate callbacks can never extend twice.
alter table public.billing_transactions
  add column if not exists provider text not null default 'paystack',
  add column if not exists provider_reference text,
  add column if not exists checkout_request_id text,
  add column if not exists phone_number text,
  add column if not exists purpose text,
  add column if not exists period_start timestamptz,
  add column if not exists period_end timestamptz,
  add column if not exists base_amount integer,
  add column if not exists discount_percent integer not null default 0,
  add column if not exists founding_offer boolean not null default false,
  add column if not exists mpesa_receipt text,
  add column if not exists provider_fee numeric,
  add column if not exists raw_callback jsonb,
  add column if not exists callback_received_at timestamptz,
  add column if not exists receipt_email_sent_at timestamptz,
  add column if not exists expires_at timestamptz,
  add column if not exists activated_at timestamptz,
  add column if not exists failure_reason text;

alter table public.billing_webhook_events
  add column if not exists provider text,
  add column if not exists payload jsonb,
  add column if not exists processed_at timestamptz;

-- Renewal reminder deduplication (T-5 / T-2 / T-0 per period).
create table if not exists public.billing_reminders (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  period_end timestamptz not null,
  offset_days integer not null,
  channel text not null default 'email',
  sent_at timestamptz not null default now(),
  unique (workspace_id, period_end, offset_days)
);

create index if not exists billing_transactions_workspace_created_idx
  on public.billing_transactions (workspace_id, created_at desc);
create index if not exists billing_transactions_pending_provider_idx
  on public.billing_transactions (provider, status, created_at)
  where status = 'pending';
create unique index if not exists billing_transactions_provider_reference_idx
  on public.billing_transactions (provider, provider_reference)
  where provider_reference is not null;
create unique index if not exists billing_transactions_mpesa_receipt_idx
  on public.billing_transactions (mpesa_receipt)
  where mpesa_receipt is not null;
create index if not exists workspace_subscriptions_provider_period_idx
  on public.workspace_subscriptions (provider, status, current_period_end);

-- RLS: workspace members may read their own billing rows; all writes go
-- through the service role from API routes. Enabling RLS here is safe for
-- the service role (it bypasses RLS) and closes any anon/authenticated
-- direct-table access the legacy tables may have had.
alter table public.workspace_subscriptions enable row level security;
alter table public.billing_transactions enable row level security;
alter table public.billing_reminders enable row level security;
alter table public.billing_webhook_events enable row level security;

drop policy if exists "workspace members read own subscription" on public.workspace_subscriptions;
create policy "workspace members read own subscription"
  on public.workspace_subscriptions for select
  using (exists (
    select 1 from public.workspace_members m
    where m.workspace_id = workspace_subscriptions.workspace_id and m.user_id = auth.uid()
  ));

drop policy if exists "workspace members read own billing transactions" on public.billing_transactions;
create policy "workspace members read own billing transactions"
  on public.billing_transactions for select
  using (exists (
    select 1 from public.workspace_members m
    where m.workspace_id = billing_transactions.workspace_id and m.user_id = auth.uid()
  ));

drop policy if exists "workspace members read own billing reminders" on public.billing_reminders;
create policy "workspace members read own billing reminders"
  on public.billing_reminders for select
  using (exists (
    select 1 from public.workspace_members m
    where m.workspace_id = billing_reminders.workspace_id and m.user_id = auth.uid()
  ));
-- billing_webhook_events: no policies on purpose (service role only).
