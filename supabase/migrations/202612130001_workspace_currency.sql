-- Workspace display currency (Wilson, 13 Dec 2026).
-- Each workspace sets the currency pipeline/deal/forecast values display in
-- (East Africa + USD). Display only: deal values are plain numbers and are
-- NOT converted when the setting changes. Subscription billing stays KES.
-- Additive / re-runnable. Reversible: drop the column.

alter table public.workspaces
  add column if not exists currency text not null default 'KES';

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'workspaces_currency_supported'
      and conrelid = 'public.workspaces'::regclass
  ) then
    alter table public.workspaces
      add constraint workspaces_currency_supported
      check (currency in ('KES','UGX','TZS','RWF','BIF','SSP','ETB','SOS','USD'));
  end if;
end $$;
