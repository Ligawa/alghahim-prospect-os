BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

ALTER TABLE public.saved_leads
  ADD COLUMN IF NOT EXISTS emails text[] NOT NULL DEFAULT '{}'::text[],
  ADD COLUMN IF NOT EXISTS contact_links text[] NOT NULL DEFAULT '{}'::text[];

UPDATE public.saved_leads AS saved
SET emails = CASE WHEN cardinality(saved.emails) = 0 THEN COALESCE(lead.emails, '{}'::text[]) ELSE saved.emails END,
    contact_links = CASE WHEN cardinality(saved.contact_links) = 0 THEN COALESCE(lead.contact_links, '{}'::text[]) ELSE saved.contact_links END,
    website = COALESCE(saved.website, lead.website),
    phone = COALESCE(saved.phone, lead.phone)
FROM public.leads AS lead
WHERE lead.id = saved.lead_id;

CREATE INDEX IF NOT EXISTS imported_businesses_business_name_trgm_idx ON public.imported_businesses USING gin (business_name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS imported_businesses_category_trgm_idx ON public.imported_businesses USING gin (category gin_trgm_ops);
CREATE INDEX IF NOT EXISTS imported_businesses_expertise_trgm_idx ON public.imported_businesses USING gin (expertise gin_trgm_ops);
CREATE INDEX IF NOT EXISTS imported_businesses_city_trgm_idx ON public.imported_businesses USING gin (city gin_trgm_ops);
CREATE INDEX IF NOT EXISTS imported_businesses_region_trgm_idx ON public.imported_businesses USING gin (region gin_trgm_ops);
CREATE INDEX IF NOT EXISTS imported_businesses_country_trgm_idx ON public.imported_businesses USING gin (country gin_trgm_ops);
CREATE INDEX IF NOT EXISTS imported_businesses_locality_trgm_idx ON public.imported_businesses USING gin (locality gin_trgm_ops);

COMMIT;
