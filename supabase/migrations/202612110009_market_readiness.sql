-- Market readiness (Wilson, 11 Dec 2026): duplicate-outreach
-- protection, dataset cleaning columns, ticket-number backfill.
-- FILE ONLY — do not apply without Wilson's explicit approval.
-- Code falls back gracefully until applied. Additive only; the
-- ticket backfill assigns numbers, it deletes nothing.

begin;

-- Suppression list honoured across every workspace.
create table if not exists public.outreach_suppressions (
  id uuid primary key default gen_random_uuid(),
  email text,
  phone text,
  domain text,
  lead_id text,
  reason text,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  check (email is not null or phone is not null or domain is not null or lead_id is not null)
);
create unique index if not exists outreach_suppressions_email_idx
  on public.outreach_suppressions (lower(email)) where email is not null;
create unique index if not exists outreach_suppressions_domain_idx
  on public.outreach_suppressions (lower(domain)) where domain is not null;

-- First-contact claims: one workspace owns outreach to a business.
create table if not exists public.outreach_contact_claims (
  id uuid primary key default gen_random_uuid(),
  identity_key text not null unique,
  lead_id text,
  workspace_id uuid references public.workspaces(id) on delete set null,
  sequence_id uuid references public.sequences(id) on delete set null,
  email text,
  phone text,
  domain text,
  company text,
  location text,
  first_contacted_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);
create index if not exists outreach_contact_claims_email_idx
  on public.outreach_contact_claims (lower(email)) where email is not null;
create index if not exists outreach_contact_claims_domain_idx
  on public.outreach_contact_claims (lower(domain)) where domain is not null;

alter table public.outreach_suppressions enable row level security;
alter table public.outreach_contact_claims enable row level security;
revoke all on public.outreach_suppressions from anon, authenticated;
revoke all on public.outreach_contact_claims from anon, authenticated;
grant all on public.outreach_suppressions to service_role;
grant all on public.outreach_contact_claims to service_role;

-- Dataset cleaning columns (canonical category, normalised phone,
-- quarantine flag). Original values are never overwritten.
alter table public.imported_businesses
  add column if not exists category_canonical text,
  add column if not exists phone_normalized text,
  add column if not exists quarantine_reason text,
  add column if not exists cleaned_at timestamptz;
create index if not exists imported_businesses_quarantine_idx
  on public.imported_businesses (quarantine_reason) where quarantine_reason is not null;
create index if not exists imported_businesses_cleaned_idx
  on public.imported_businesses (cleaned_at) where cleaned_at is null;
create index if not exists imported_businesses_category_canonical_idx
  on public.imported_businesses (lower(category_canonical));

-- Backfill TKT numbers for tickets created before numbering.
-- Deterministic per ticket id, mapped into the unambiguous alphabet.
do $$
declare
  ticket record;
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  candidate text;
  i integer;
  hash text;
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'crm_tickets'
               and column_name = 'ticket_number') then
    for ticket in select id from public.crm_tickets where ticket_number is null loop
      hash := md5(ticket.id::text);
      candidate := 'TKT-';
      for i in 1..6 loop
        candidate := candidate || substr(alphabet,
          1 + (('x' || substr(hash, i * 2 - 1, 2))::bit(8)::integer % length(alphabet)), 1);
      end loop;
      begin
        update public.crm_tickets set ticket_number = candidate
        where id = ticket.id and ticket_number is null;
      exception when unique_violation then
        -- Astronomically unlikely; code backfill will assign on read.
        null;
      end;
    end loop;
  end if;
end $$;

commit;
