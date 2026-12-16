-- Paid-seat enforcement (billing defects, 15 Dec 2026).
-- Apply BEFORE deploying code that writes paid_seats on activation.
-- Until applied, getSubscriptionRow falls back to legacy columns and
-- seatCapFor uses the plan limit; activation upsert would fail, so
-- deploy order matters: migration first, then code.
alter table public.workspace_subscriptions
  add column if not exists paid_seats integer check (paid_seats is null or paid_seats > 0);
comment on column public.workspace_subscriptions.paid_seats is
  'Seats paid for in the current period (per-seat pricing). Invite cap = min(plan seat limit, paid_seats) while active.';
