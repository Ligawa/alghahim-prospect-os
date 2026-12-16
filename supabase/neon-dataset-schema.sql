-- Neon dataset schema (run in the NEW Neon project, not Supabase).
-- Mirrors public.imported_businesses incl. cleaning columns.
create extension if not exists pgcrypto;
create extension if not exists pg_trgm;

create table if not exists public.imported_businesses (
  id uuid primary key default gen_random_uuid(),
  dataset_key text not null unique,
  business_name text not null,
  email text,
  phone text,
  social_media text,
  country text,
  region text,
  city text,
  locality text,
  category text,
  expertise text,
  website text,
  contact_person text,
  source_url text,
  category_canonical text,
  phone_normalized text,
  quarantine_reason text,
  cleaned_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists imported_businesses_city_idx on public.imported_businesses (lower(city));
create index if not exists imported_businesses_region_idx on public.imported_businesses (lower(region));
create index if not exists imported_businesses_country_idx on public.imported_businesses (lower(country));
create index if not exists imported_businesses_category_idx on public.imported_businesses (lower(category));
create index if not exists imported_businesses_category_canonical_idx on public.imported_businesses (lower(category_canonical));
create index if not exists imported_businesses_quarantine_idx on public.imported_businesses (quarantine_reason) where quarantine_reason is not null;
create index if not exists imported_businesses_business_name_trgm_idx on public.imported_businesses using gin (business_name gin_trgm_ops);
create index if not exists imported_businesses_category_trgm_idx on public.imported_businesses using gin (category gin_trgm_ops);
create index if not exists imported_businesses_expertise_trgm_idx on public.imported_businesses using gin (expertise gin_trgm_ops);
create index if not exists imported_businesses_city_trgm_idx on public.imported_businesses using gin (city gin_trgm_ops);
create index if not exists imported_businesses_region_trgm_idx on public.imported_businesses using gin (region gin_trgm_ops);
create index if not exists imported_businesses_country_trgm_idx on public.imported_businesses using gin (country gin_trgm_ops);
create index if not exists imported_businesses_locality_trgm_idx on public.imported_businesses using gin (locality gin_trgm_ops);
