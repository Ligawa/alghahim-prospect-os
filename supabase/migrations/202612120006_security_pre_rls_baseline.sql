-- Security PR-E (12 Dec 2026): RLS baseline + per-seat billing column.
-- Apply BEFORE/WITH the PR-E merge: checkout inserts billing_transactions.seats.
-- Additive / re-runnable.
--
-- RLS baseline: enable row level security on every public table that
-- does not have it yet. Tables with existing policies are untouched.
-- Tables with no policy become service-role only (the app accesses data
-- through the service client after its own authorization checks), which
-- closes direct anon/authenticated reads of core tables created outside
-- the migrations. Verify after applying:
--   select tablename, rowsecurity from pg_tables where schemaname='public' and not rowsecurity;
-- (expect 0 rows)

do $$
declare r record;
begin
  for r in
    select tablename from pg_tables
    where schemaname = 'public' and not rowsecurity
  loop
    execute format('alter table public.%I enable row level security', r.tablename);
  end loop;
end $$;

-- Per-seat pricing (Wilson, 12 Dec 2026): record how many team members
-- a payment covered, so receipts/audits can explain the amount.
alter table public.billing_transactions
  add column if not exists seats integer not null default 1 check (seats > 0);
