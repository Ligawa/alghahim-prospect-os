/**
 * Pure helpers for the East Africa dataset filters (Phase 1 §3.2).
 * Kept free of framework/DB imports so they are unit-testable, in the same
 * style as lib/search-utils.ts.
 *
 * The dataset has no headcount, revenue or funding field, so there is no
 * true size filter to build. The only size signals are proxies from the
 * public listing itself — a website, a social profile, a named contact
 * person — never an invented headcount or revenue band (plan §6 risk 3).
 */

export type DatasetFilters = {
  category?: string
  country?: string
  region?: string
  city?: string
  hasEmail?: boolean
  hasWebsite?: boolean
  hasSocial?: boolean
  hasContactPerson?: boolean
}

export const DATASET_FILTER_MAX_LENGTH = 100

export type FilterOption = { value: string; count: number }

export type DatasetFilterOptions = {
  categories: FilterOption[]
  countries: FilterOption[]
  regions: FilterOption[]
  cities: FilterOption[]
}

export const EMPTY_DATASET_FILTER_OPTIONS: DatasetFilterOptions = {
  categories: [],
  countries: [],
  regions: [],
  cities: [],
}

const STRING_FILTER_KEYS = ['category', 'country', 'region', 'city'] as const
type StringFilterKey = (typeof STRING_FILTER_KEYS)[number]

const BOOLEAN_FILTER_KEYS = ['hasEmail', 'hasWebsite', 'hasSocial', 'hasContactPerson'] as const
type BooleanFilterKey = (typeof BOOLEAN_FILTER_KEYS)[number]

const BOOLEAN_PARAM_NAMES: Record<BooleanFilterKey, string> = {
  hasEmail: 'hasEmail',
  hasWebsite: 'hasWebsite',
  hasSocial: 'hasSocial',
  hasContactPerson: 'hasContactPerson',
}

function cleanStringFilter(value: string | null | undefined): string | undefined {
  const trimmed = (value ?? '').trim()
  if (!trimmed) return undefined
  return trimmed.slice(0, DATASET_FILTER_MAX_LENGTH)
}

/**
 * Strict yes/no parsing: 'yes'/'true'/'1' mean yes, 'no'/'false'/'0' mean
 * no. Anything else is ignored, so a junk value never becomes a filter.
 */
export function parseBooleanFilter(value: string | null | undefined): boolean | undefined {
  if (value == null) return undefined
  switch (value.trim().toLowerCase()) {
    case 'yes':
    case 'true':
    case '1':
      return true
    case 'no':
    case 'false':
    case '0':
      return false
    default:
      return undefined
  }
}

/** Parse and validate a filter set from URL params. Junk is ignored. */
export function parseDatasetFilters(params: URLSearchParams): DatasetFilters {
  const filters: DatasetFilters = {}
  for (const key of STRING_FILTER_KEYS) {
    const cleaned = cleanStringFilter(params.get(key))
    if (cleaned) filters[key] = cleaned
  }
  for (const key of BOOLEAN_FILTER_KEYS) {
    const parsed = parseBooleanFilter(params.get(BOOLEAN_PARAM_NAMES[key]))
    if (parsed !== undefined) filters[key] = parsed
  }
  return filters
}

/** Serialise a filter set back to URL params (for the search fetch URL). */
export function datasetFiltersToParams(filters: DatasetFilters): URLSearchParams {
  const params = new URLSearchParams()
  for (const key of STRING_FILTER_KEYS) {
    if (filters[key]) params.set(key, filters[key] as string)
  }
  for (const key of BOOLEAN_FILTER_KEYS) {
    if (filters[key] !== undefined) params.set(BOOLEAN_PARAM_NAMES[key], filters[key] ? 'yes' : 'no')
  }
  return params
}

/** True when at least one filter would narrow the dataset search. */
export function hasActiveDatasetFilter(filters: DatasetFilters): boolean {
  return (
    STRING_FILTER_KEYS.some((key) => Boolean(filters[key])) ||
    BOOLEAN_FILTER_KEYS.some((key) => filters[key] !== undefined)
  )
}

/**
 * Validate an unknown saved value (for example from sessionStorage) into a
 * filter set. Anything malformed is dropped, never trusted as-is.
 */
export function coerceDatasetFilters(value: unknown): DatasetFilters {
  if (!value || typeof value !== 'object') return {}
  const record = value as Record<string, unknown>
  const params = new URLSearchParams()
  for (const key of STRING_FILTER_KEYS) {
    if (typeof record[key] === 'string') params.set(key, record[key] as string)
  }
  for (const key of BOOLEAN_FILTER_KEYS) {
    if (typeof record[key] === 'boolean') params.set(BOOLEAN_PARAM_NAMES[key], (record[key] as boolean) ? 'yes' : 'no')
  }
  return parseDatasetFilters(params)
}

/** One scanned dataset row — the only columns the option counts are built from. */
export type DatasetFilterRow = {
  category: string | null
  country: string | null
  region: string | null
  city: string | null
}

/**
 * Keep only the rows matching the parent selection. This is the cascading
 * step: regions are counted from rows in the selected country, cities from
 * rows in the selected region.
 */
export function narrowFilterRows(
  rows: DatasetFilterRow[],
  selection: Pick<DatasetFilters, 'country' | 'region'>,
): DatasetFilterRow[] {
  return rows.filter((row) => {
    if (selection.country && (row.country ?? '').trim().toLowerCase() !== selection.country.trim().toLowerCase()) return false
    if (selection.region && (row.region ?? '').trim().toLowerCase() !== selection.region.trim().toLowerCase()) return false
    return true
  })
}

function countValues(rows: DatasetFilterRow[], key: keyof DatasetFilterRow): FilterOption[] {
  // Group case-insensitively: "Nairobi" and "nairobi" are the same pool.
  // The display value keeps the most common casing seen in the data.
  const counts = new Map<string, { display: string; count: number }>()
  for (const row of rows) {
    const raw = (row[key] ?? '').trim()
    if (!raw) continue
    const groupKey = raw.toLowerCase()
    const entry = counts.get(groupKey)
    if (entry) {
      entry.count += 1
    } else {
      counts.set(groupKey, { display: raw, count: 1 })
    }
  }
  return [...counts.values()]
    .map(({ display, count }) => ({ value: display, count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

/**
 * Group-by counts for each dimension, ordered by count desc, capped at
 * `limit` values per dimension. Counts come from the scanned rows, never
 * from the current search page.
 */
export function countFilterOptions(rows: DatasetFilterRow[], limit = 200): DatasetFilterOptions {
  return {
    categories: countValues(rows, 'category').slice(0, limit),
    countries: countValues(rows, 'country').slice(0, limit),
    regions: countValues(rows, 'region').slice(0, limit),
    cities: countValues(rows, 'city').slice(0, limit),
  }
}

/**
 * Drop any child selection the current (possibly narrowed) option lists no
 * longer offer — for example a region that the newly selected country has
 * no rows for. The narrowed lists come from the server; this keeps the
 * panel state consistent with them.
 */
/**
 * Pair country labels with exact database counts (11 Dec 2026 live check:
 * country labels/counts appeared shifted, and a narrowed scan reported
 * the filtered subset as the country's total). The scan only discovers
 * which countries exist; each count comes from an exact head-count query
 * for that country, so a label can never carry another country's number
 * and totals tally with the live table whatever its size.
 */
export function mergeExactCountryCounts(
  discovered: FilterOption[],
  exactCounts: Map<string, number>,
): FilterOption[] {
  return discovered
    .map((option) => ({ value: option.value, count: exactCounts.get(option.value.toLowerCase()) ?? option.count }))
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
}

export function pruneFiltersToOptions(filters: DatasetFilters, options: DatasetFilterOptions): DatasetFilters {
  const offered = (list: FilterOption[], value?: string) => {
    if (!value) return false
    return list.some((option) => option.value.toLowerCase() === value.trim().toLowerCase())
  }
  const pruned: DatasetFilters = { ...filters }
  if (pruned.country && !offered(options.countries, pruned.country)) {
    delete pruned.country
    delete pruned.region
    delete pruned.city
  }
  if (pruned.region && !offered(options.regions, pruned.region)) {
    delete pruned.region
    delete pruned.city
  }
  if (pruned.city && !offered(options.cities, pruned.city)) {
    delete pruned.city
  }
  if (pruned.category && !offered(options.categories, pruned.category)) {
    delete pruned.category
  }
  return pruned
}
