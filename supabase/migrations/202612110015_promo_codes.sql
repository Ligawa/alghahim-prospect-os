-- Promo codes (Wilson, 11 Dec 2026). Additive, service-role only.
create table if not exists public.promo_codes (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  discount_percent integer not null check (discount_percent between 1 and 90),
  max_uses integer check (max_uses is null or max_uses > 0),
  uses_count integer not null default 0,
  expires_at timestamptz,
  active boolean not null default true,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.promo_redemptions (
  id uuid primary key default gen_random_uuid(),
  promo_code_id uuid not null references public.promo_codes (id) on delete cascade,
  code text not null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  user_id uuid,
  transaction_reference text,
  discount_percent integer not null,
  created_at timestamptz not null default now()
);
alter table public.billing_transactions add column if not exists promo_code text;
alter table public.billing_transactions add column if not exists promo_discount_percent integer;
alter table public.promo_codes enable row level security;
alter table public.promo_redemptions enable row level security;
revoke all on public.promo_codes from anon, authenticated;
revoke all on public.promo_redemptions from anon, authenticated;
grant all on public.promo_codes to service_role;
grant all on public.promo_redemptions to service_role;
