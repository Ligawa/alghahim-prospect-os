-- Security PR-A (12 Dec 2026): durable signup rate limiting.
-- Stores only SHA-256 hashes of IP / email / phone, never raw values.
create table if not exists public.signup_attempts (
  id uuid primary key default gen_random_uuid(),
  ip_hash text not null,
  email_hash text not null,
  phone_hash text not null,
  created_at timestamptz not null default now()
);
create index if not exists signup_attempts_ip_idx on public.signup_attempts (ip_hash, created_at desc);
create index if not exists signup_attempts_email_idx on public.signup_attempts (email_hash, created_at desc);
create index if not exists signup_attempts_phone_idx on public.signup_attempts (phone_hash, created_at desc);
alter table public.signup_attempts enable row level security;
-- No policies: service-role only.
