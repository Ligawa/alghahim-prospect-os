import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeWebsite, sanitizeSearchTerm, searchLocationTerms } from '@/lib/directory'
import {
  countFilterOptions,
  mergeExactCountryCounts,
  narrowFilterRows,
  type DatasetFilterOptions,
  type DatasetFilterRow,
  type DatasetFilters,
} from '@/lib/dataset-filters'
import { datasetFilterOptionsNeon, searchDatasetNeon } from '@/lib/dataset-db'

export async function searchImportedBusinesses(service: SupabaseClient, query: string, location: string, limit = 300, filters: DatasetFilters = {}, offset = 0) {
  const term = sanitizeSearchTerm(query)
  const placeTerms = searchLocationTerms(location)
  if (!term || !placeTerms.length) return []

  // Neon dataset (DATASET_DATABASE_URL set): same shape, Supabase untouched.
  const neonRows = await searchDatasetNeon(term, placeTerms, limit, filters, offset).catch((reason) => {
    console.error('[dataset] Neon search failed, falling back to Supabase', reason)
    return null
  })
  if (neonRows) return neonRows.map(mapDatasetRow)

  let search = service
    .from('imported_businesses')
    .select('dataset_key, business_name, email, phone, social_media, country, region, city, locality, category, expertise, website, contact_person, source_url')
    .or(`business_name.ilike.%${term}%,category.ilike.%${term}%,expertise.ilike.%${term}%`)

  for (const placeTerm of placeTerms) {
    search = search.or(`city.ilike.%${placeTerm}%,region.ilike.%${placeTerm}%,country.ilike.%${placeTerm}%,locality.ilike.%${placeTerm}%`)
  }

  // Dataset filters (§3.2): exact match, case-insensitive, using the
  // existing lower() indexes (migration 202612090001). They AND with the
  // text/location search above. The ilike calls carry no wildcards, so
  // they match the whole value, not a substring.
  if (filters.category) search = search.ilike('category', escapeIlikeValue(filters.category))
  if (filters.country) search = search.ilike('country', escapeIlikeValue(filters.country))
  if (filters.region) search = search.ilike('region', escapeIlikeValue(filters.region))
  if (filters.city) search = search.ilike('city', escapeIlikeValue(filters.city))
  if (filters.hasEmail === true) search = search.not('email', 'is', null).neq('email', '')
  else if (filters.hasEmail === false) search = search.or('email.is.null,email.eq.')
  if (filters.hasWebsite === true) search = search.not('website', 'is', null).neq('website', '')
  else if (filters.hasWebsite === false) search = search.or('website.is.null,website.eq.')
  if (filters.hasSocial === true) search = search.not('social_media', 'is', null).neq('social_media', '')
  else if (filters.hasSocial === false) search = search.or('social_media.is.null,social_media.eq.')
  if (filters.hasContactPerson === true) search = search.not('contact_person', 'is', null).neq('contact_person', '')
  else if (filters.hasContactPerson === false) search = search.or('contact_person.is.null,contact_person.eq.')

  // Quarantined rows (dataset cleaning) never surface in prospecting.
  // Pre-migration the column does not exist: retry without the filter.
  let { data, error } = await search
    .is('quarantine_reason', null)
    .order('business_name', { ascending: true })
    .order('dataset_key', { ascending: true })
    .range(offset, offset + limit - 1)
    .abortSignal(AbortSignal.timeout(6000))
  if (error && (error.code === '42703' || error.code === 'PGRST204')) {
    ;({ data, error } = await search
      .order('business_name', { ascending: true })
      .order('dataset_key', { ascending: true })
      .range(offset, offset + limit - 1)
      .abortSignal(AbortSignal.timeout(6000)))
  }

  if (error) {
    console.error('[v0] imported business search failed', { code: error.code, message: error.message })
    throw new Error('East Africa dataset search failed.')
  }

  return (data ?? []).map(mapDatasetRow)
}

function mapDatasetRow(business: any) {
    const locationLabel = [business.locality, business.city, business.region, business.country].filter(Boolean).join(', ')
    const id = `east-africa:${business.dataset_key}`
    return {
      id,
      place_id: id,
      company: business.business_name,
      industry: business.category || business.expertise || 'Local business',
      location: locationLabel,
      website: normalizeWebsite(business.website ?? ''),
      phone: business.phone ?? '',
      emails: business.email ? [business.email] : [],
      contactLinks: business.social_media ? [normalizeWebsite(business.social_media)].filter(Boolean) : [],
      rating: null,
      reviewsCount: 0,
      mapsUrl: '',
      initials: business.business_name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join('').toUpperCase() || 'BD',
      reason: 'From the supplied East Africa business dataset. Contact details and current operating status have not been independently verified.',
      gap: business.website ? 'Imported directory listing' : 'No website listed',
      source: 'east_africa_dataset' as const,
      sourceUrl: business.source_url ?? '',
      contactPerson: business.contact_person ?? '',
      expertise: business.expertise ?? '',
    }
}

/** Escape LIKE wildcards so filter values match literally in ilike. */
export function escapeIlikeValue(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/%/g, '\\%').replace(/_/g, '\\_')
}

const FILTER_OPTION_SCAN_PAGE_SIZE = 1000
const FILTER_OPTION_SCAN_TIMEOUT_MS = 10000
const FILTER_OPTION_SCAN_CONCURRENCY = 8

async function scanFilterPage(
  service: SupabaseClient,
  narrow: Pick<DatasetFilters, 'country' | 'region'>,
  page: number,
): Promise<DatasetFilterRow[]> {
  let query = service
    .from('imported_businesses')
    .select('category,country,region,city')
    .order('id', { ascending: true })
  if (narrow.country) query = query.ilike('country', escapeIlikeValue(narrow.country))
  if (narrow.region) query = query.ilike('region', escapeIlikeValue(narrow.region))
  // Counts must match search: quarantined rows are excluded there, so
  // exclude them here too (retry without filter pre-migration).
  let { data, error } = await query
    .is('quarantine_reason', null)
    .range(page * FILTER_OPTION_SCAN_PAGE_SIZE, (page + 1) * FILTER_OPTION_SCAN_PAGE_SIZE - 1)
    .abortSignal(AbortSignal.timeout(FILTER_OPTION_SCAN_TIMEOUT_MS))
  if (error && (error.code === '42703' || error.code === 'PGRST204')) {
    ;({ data, error } = await query
      .range(page * FILTER_OPTION_SCAN_PAGE_SIZE, (page + 1) * FILTER_OPTION_SCAN_PAGE_SIZE - 1)
      .abortSignal(AbortSignal.timeout(FILTER_OPTION_SCAN_TIMEOUT_MS)))
  }
  if (error) {
    console.error('[v0] dataset filter options scan failed', { code: error.code, message: error.message, page })
    throw new Error('East Africa dataset filter options failed.')
  }
  return (data ?? []) as DatasetFilterRow[]
}

/**
 * Distinct filter values with counts for category, country, region, city,
 * ordered by count desc and capped at 200 per dimension.
 *
 * supabase-js exposes no GROUP BY, so the counts are built from a single
 * paged scan of the four columns (51,888 rows, four short strings each),
 * counted in memory with countFilterOptions. The scan honours the parent
 * selection, so asking with a country returns only that country's regions,
 * and with a region only that region's cities (cascading). Callers should
 * cache the result — the /api/dataset/filters route caches it for 5 minutes.
 */
export async function getDatasetFilterOptions(
  service: SupabaseClient,
  narrow: Pick<DatasetFilters, 'country' | 'region'> = {},
): Promise<DatasetFilterOptions> {
  const neonOptions = await datasetFilterOptionsNeon(narrow).catch((reason) => {
    console.error('[dataset] Neon filter options failed, falling back to Supabase', reason)
    return null
  })
  if (neonOptions) return neonOptions
  let countQuery = service.from('imported_businesses').select('id', { count: 'exact', head: true })
  if (narrow.country) countQuery = countQuery.ilike('country', escapeIlikeValue(narrow.country))
  if (narrow.region) countQuery = countQuery.ilike('region', escapeIlikeValue(narrow.region))
  let { count, error: countError } = await countQuery.is('quarantine_reason', null).abortSignal(AbortSignal.timeout(FILTER_OPTION_SCAN_TIMEOUT_MS))
  if (countError && (countError.code === '42703' || countError.code === 'PGRST204')) {
    ;({ count, error: countError } = await countQuery.abortSignal(AbortSignal.timeout(FILTER_OPTION_SCAN_TIMEOUT_MS)))
  }
  if (countError) {
    console.error('[v0] dataset filter options count failed', { code: countError.code, message: countError.message })
    throw new Error('East Africa dataset filter options failed.')
  }
  const total = count ?? 0
  const pageCount = Math.ceil(total / FILTER_OPTION_SCAN_PAGE_SIZE)
  const rows: DatasetFilterRow[] = []
  for (let start = 0; start < pageCount; start += FILTER_OPTION_SCAN_CONCURRENCY) {
    const batch = await Promise.all(
      Array.from({ length: Math.min(FILTER_OPTION_SCAN_CONCURRENCY, pageCount - start) }, (_, i) =>
        scanFilterPage(service, narrow, start + i),
      ),
    )
    rows.push(...batch.flat())
  }
  // Defensive second pass through the pure narrowing helper: the scan was
  // already filtered server-side, so this is normally a no-op.
  const options = countFilterOptions(narrowFilterRows(rows, narrow))
  // Country counts are always full-dataset totals with exact head counts
  // per country (11 Dec 2026: a narrowed scan showed "Kenya (2,040)" —
  // the Nairobi subset — as Kenya's total, and scan-derived counts could
  // drift from the table while a bulk import was running).
  const countryRows = narrow.country || narrow.region
    ? await scanAllCountryRows(service)
    : rows
  const discovered = countFilterOptions(countryRows).countries
  const exact = new Map<string, number>()
  await Promise.all(discovered.map(async (option) => {
    const { count } = await service
      .from('imported_businesses')
      .select('id', { count: 'exact', head: true })
      .ilike('country', escapeIlikeValue(option.value))
      .is('quarantine_reason', null)
      .abortSignal(AbortSignal.timeout(FILTER_OPTION_SCAN_TIMEOUT_MS))
    if (typeof count === 'number') exact.set(option.value.toLowerCase(), count)
  }))
  options.countries = mergeExactCountryCounts(discovered, exact)
  return options
}

/** Country column for the whole dataset, paged sequentially by id. */
async function scanAllCountryRows(service: SupabaseClient): Promise<DatasetFilterRow[]> {
  const rows: DatasetFilterRow[] = []
  for (let page = 0; ; page++) {
    const { data, error } = await service
      .from('imported_businesses')
      .select('country')
      .is('quarantine_reason', null)
      .order('id', { ascending: true })
      .range(page * FILTER_OPTION_SCAN_PAGE_SIZE, (page + 1) * FILTER_OPTION_SCAN_PAGE_SIZE - 1)
      .abortSignal(AbortSignal.timeout(FILTER_OPTION_SCAN_TIMEOUT_MS))
    if (error) throw new Error('East Africa dataset filter options failed.')
    const batch = (data ?? []) as { country: string | null }[]
    rows.push(...batch.map((row) => ({ category: null, country: row.country, region: null, city: null })))
    if (batch.length < FILTER_OPTION_SCAN_PAGE_SIZE) break
  }
  return rows
}
