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
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.imported_businesses enable row level security;
revoke all on public.imported_businesses from anon, authenticated;
grant select, insert, update on public.imported_businesses to service_role;
create index if not exists imported_businesses_city_idx on public.imported_businesses (lower(city));
create index if not exists imported_businesses_region_idx on public.imported_businesses (lower(region));
create index if not exists imported_businesses_country_idx on public.imported_businesses (lower(country));
create index if not exists imported_businesses_category_idx on public.imported_businesses (lower(category));
