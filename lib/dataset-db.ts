import { neon } from '@neondatabase/serverless'
import type { DatasetFilterOptions, DatasetFilters } from '@/lib/dataset-filters'

/**
 * External dataset Postgres (Neon Free, Wilson 16 Dec 2026).
 *
 * Split-database cutover: Supabase stays system of record for Auth,
 * users, workspaces, billing and CRM. Only `imported_businesses`
 * (the bulk reference dataset) moves to Neon. Server-only: the
 * connection string lives in DATASET_DATABASE_URL (Vercel env),
 * never NEXT_PUBLIC_*, never shipped to the browser.
 *
 * When DATASET_DATABASE_URL is unset every helper returns null and
 * callers fall back to the Supabase table, so merging this code
 * changes nothing until the Neon copy is verified and the env var
 * is set. Rollback = unset the env var. The Supabase copy is NOT
 * deleted by this code; deletion needs Wilson's separate confirm
 * after Neon verification.
 */

export type DatasetRow = {
  dataset_key: string
  business_name: string
  email: string | null
  phone: string | null
  social_media: string | null
  country: string | null
  region: string | null
  city: string | null
  locality: string | null
  category: string | null
  expertise: string | null
  website: string | null
  contact_person: string | null
  source_url: string | null
}

export function datasetDatabaseConfigured(): boolean {
  return Boolean(process.env.DATASET_DATABASE_URL?.trim())
}

function sql() {
  const url = process.env.DATASET_DATABASE_URL?.trim()
  if (!url) return null
  return neon(url)
}

/** Escape LIKE wildcards so user terms match literally. */
export function escapeLike(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

const COLUMNS = `dataset_key, business_name, email, phone, social_media,
  country, region, city, locality, category, expertise, website,
  contact_person, source_url`

export async function searchDatasetNeon(
  term: string,
  placeTerms: string[],
  limit: number,
  filters: DatasetFilters,
  offset = 0,
): Promise<DatasetRow[] | null> {
  const db = sql()
  if (!db) return null
  const like = `%${escapeLike(term)}%`
  const places = placeTerms.map((p) => `%${escapeLike(p)}%`)
  const rows = await db.query(
    `select ${COLUMNS} from imported_businesses
     where quarantine_reason is null
       and (business_name ilike $1 or category ilike $1 or expertise ilike $1)
       and (select bool_and(
              city ilike place.term or region ilike place.term
              or country ilike place.term or locality ilike place.term)
            from unnest($2::text[]) as place(term))
       and ($3::text is null or category ilike $3)
       and ($4::text is null or country ilike $4)
       and ($5::text is null or region ilike $5)
       and ($6::text is null or city ilike $6)
       and ($7::boolean is null or (email is not null and email <> '') = $7)
       and ($8::boolean is null or (website is not null and website <> '') = $8)
       and ($9::boolean is null or (social_media is not null and social_media <> '') = $9)
       and ($10::boolean is null or (contact_person is not null and contact_person <> '') = $10)
     order by business_name asc, dataset_key asc
     limit $11 offset $12`,
    [
      like, places,
      filters.category ? escapeLike(filters.category) : null,
      filters.country ? escapeLike(filters.country) : null,
      filters.region ? escapeLike(filters.region) : null,
      filters.city ? escapeLike(filters.city) : null,
      filters.hasEmail ?? null, filters.hasWebsite ?? null,
      filters.hasSocial ?? null, filters.hasContactPerson ?? null,
      Math.min(Math.max(limit, 1), 1000),
      Math.min(Math.max(offset, 0), 100000),
    ],
  )
  return rows as DatasetRow[]
}

export async function datasetFilterOptionsNeon(
  narrow: Pick<DatasetFilters, 'country' | 'region'>,
): Promise<DatasetFilterOptions | null> {
  const db = sql()
  if (!db) return null
  const country = narrow.country ? escapeLike(narrow.country) : null
  const region = narrow.region ? escapeLike(narrow.region) : null
  const dim = async (column: string, applyNarrow: boolean) => {
    const rows = await db.query(
      `select ${column} as value, count(*)::int as count
       from imported_businesses
       where quarantine_reason is null and ${column} is not null and ${column} <> ''
         and ($1::text is null or country ilike $1)
         and ($2::text is null or region ilike $2)
       group by ${column} order by count desc, value asc limit 200`,
      applyNarrow ? [country, region] : [null, null],
    )
    return (rows as { value: string; count: number }[]).map((r) => ({ value: r.value, count: Number(r.count) }))
  }
  const [categories, countries, regions, cities] = await Promise.all([
    dim('category', true), dim('country', false), dim('region', true), dim('city', true),
  ])
  return { categories, countries, regions, cities }
}

export async function datasetByKeyNeon(datasetKey: string): Promise<DatasetRow | null | undefined> {
  const db = sql()
  if (!db) return undefined // not configured: caller falls back
  const rows = await db.query(
    `select ${COLUMNS} from imported_businesses where dataset_key = $1 limit 1`,
    [datasetKey],
  )
  return (rows[0] as DatasetRow | undefined) ?? null
}

export type DatasetCounts = {
  total: number
  withEmail: number
  withPhone: number
  withContact: number
  byCountry: { country: string; businesses: number }[]
}

export async function datasetCountsNeon(): Promise<DatasetCounts | null> {
  const db = sql()
  if (!db) return null
  const [totals, countries] = await Promise.all([
    db.query(
      `select count(*)::int as total,
         count(*) filter (where email is not null and email <> '')::int as with_email,
         count(*) filter (where phone is not null and phone <> '')::int as with_phone,
         count(*) filter (where contact_person is not null and contact_person <> '')::int as with_contact
       from imported_businesses`,
    ),
    db.query(
      `select coalesce(nullif(trim(country), ''), 'Unknown') as country,
         count(*)::int as businesses
       from imported_businesses group by 1 order by businesses desc`,
    ),
  ])
  const t = totals[0] as Record<string, number>
  return {
    total: Number(t.total), withEmail: Number(t.with_email),
    withPhone: Number(t.with_phone), withContact: Number(t.with_contact),
    byCountry: (countries as { country: string; businesses: number }[])
      .map((r) => ({ country: r.country, businesses: Number(r.businesses) })),
  }
}
