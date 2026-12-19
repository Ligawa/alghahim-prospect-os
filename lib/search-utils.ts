/**
 * Pure helpers for prospect search results: source filtering and cross-source
 * dedupe. Kept free of framework/DB imports so they are unit-testable.
 */

export type SearchSource = 'east_africa_dataset' | 'directory' | 'google'

export const SEARCH_SOURCES: SearchSource[] = ['east_africa_dataset', 'directory', 'google']

export const SEARCH_SOURCE_LABELS: Record<SearchSource, string> = {
  east_africa_dataset: 'East Africa dataset',
  directory: 'Directory',
  google: 'Google Places',
}

export type SearchablePlace = {
  id: string
  company: string
  phone?: string | null
  website?: string | null
  source?: string
  emails?: string[]
  contactLinks?: string[]
  rating?: number | null
  reviewsCount?: number
  mapsUrl?: string
  location?: string
  industry?: string
}

const SOURCE_PRIORITY: Record<string, number> = {
  east_africa_dataset: 0,
  directory: 1,
  google: 2,
}

const SOURCE_ALIASES: Record<string, SearchSource> = {
  east_africa_dataset: 'east_africa_dataset',
  dataset: 'east_africa_dataset',
  directory: 'directory',
  google: 'google',
}

/** Parse the `sources` query param: `all` (or absent/invalid) means every source. */
export function parseSourcesParam(value: string | null): SearchSource[] {
  if (!value) return SEARCH_SOURCES
  const wanted = value
    .split(',')
    .map((part) => SOURCE_ALIASES[part.trim().toLowerCase()])
    .filter((part): part is SearchSource => Boolean(part))
  return wanted.length ? [...new Set(wanted)] : SEARCH_SOURCES
}

export function normalizeCompanyName(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\b(ltd|limited|inc|llc|co|company|group|holdings)\b/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * East African numbers in international (+254…) and local trunk (0…)
 * formats collapse to the same national key, so a dataset row and a
 * Google Places row for one business dedupe in every covered country,
 * not only Kenya. Calling codes: KE 254, TZ 255, UG 256, RW 250,
 * BI 257, SS 211, ET 251.
 */
const EA_CALLING_CODES = ['254', '255', '256', '250', '257', '211', '251']

export function normalizePhone(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '')
  for (const code of EA_CALLING_CODES) {
    if (digits.startsWith(code) && digits.length >= code.length + 7) {
      return digits.slice(code.length).replace(/^0/, '')
    }
  }
  if (digits.length >= 9 && digits.startsWith('0')) return digits.slice(1)
  return digits
}

export function normalizeWebsiteHost(value: string | null | undefined): string {
  const trimmed = (value ?? '').trim()
  if (!trimmed) return ''
  const candidate = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    return new URL(candidate).hostname.toLowerCase().replace(/^www\./, '')
  } catch {
    return trimmed.toLowerCase().replace(/^www\./, '').split('/')[0]
  }
}

function sourcePriority(place: SearchablePlace): number {
  return SOURCE_PRIORITY[place.source ?? ''] ?? 3
}

/**
 * Remove identical businesses that appear in more than one source.
 * Two rows are the same business when their normalised company names match
 * AND they share a non-empty normalised phone number. When neither row has a
 * phone, a shared website host is the identity signal instead — a shared
 * website alone never merges rows, because branches of one chain share the
 * central website but have their own phones.
 * Source priority is East Africa dataset > directory > Google Places, so the
 * dataset row survives when a business is listed twice.
 */
export function dedupePlaces<T extends SearchablePlace>(places: T[]): T[] {
  const ordered = [...places].sort((a, b) => sourcePriority(a) - sourcePriority(b))
  const seenPhones = new Map<string, T>()
  const seenHosts = new Map<string, T>()
  const kept: T[] = []
  for (const input of ordered) {
    // Clone before merging: dedupe must never mutate caller rows (a merged
    // duplicate's emails leaked into the source dataset row in search).
    const place = { ...input, emails: input.emails ? [...input.emails] : input.emails, contactLinks: input.contactLinks ? [...input.contactLinks] : input.contactLinks }
    const name = normalizeCompanyName(place.company)
    if (!name) {
      kept.push(place)
      continue
    }
    const phone = normalizePhone(place.phone)
    const host = normalizeWebsiteHost(place.website)
    const phoneKey = phone ? `${name}|phone:${phone}` : ''
    const hostKey = host ? `${name}|host:${host}` : ''
    const existing =
      (phoneKey ? seenPhones.get(phoneKey) : undefined) ??
      (!phoneKey && hostKey ? seenHosts.get(hostKey) : undefined)
    if (existing) {
      mergeMissingFields(existing, place)
      continue
    }
    if (phoneKey) seenPhones.set(phoneKey, place)
    if (hostKey) seenHosts.set(hostKey, place)
    kept.push(place)
  }
  return kept
}

/**
 * The surviving (higher-priority) row keeps its identity and contacts;
 * fields it lacks are filled from the duplicate — e.g. a dataset row
 * gains the Google rating, review count and Maps link instead of those
 * being thrown away with the Google row.
 */
function mergeMissingFields<T extends SearchablePlace>(target: T, duplicate: T): void {
  if (!target.phone && duplicate.phone) target.phone = duplicate.phone
  if (!target.website && duplicate.website) target.website = duplicate.website
  if (!target.mapsUrl && duplicate.mapsUrl) target.mapsUrl = duplicate.mapsUrl
  if ((target.rating === null || target.rating === undefined) && duplicate.rating != null) {
    target.rating = duplicate.rating
    target.reviewsCount = duplicate.reviewsCount
  }
  if (!target.location && duplicate.location) target.location = duplicate.location
  if (!target.industry && duplicate.industry) target.industry = duplicate.industry
  if (duplicate.emails?.length) {
    target.emails = [...new Set([...(target.emails ?? []), ...duplicate.emails])]
  }
  if (duplicate.contactLinks?.length) {
    target.contactLinks = [...new Set([...(target.contactLinks ?? []), ...duplicate.contactLinks])]
  }
}

/** Keep only results from the requested sources. */
export function filterPlacesBySource<T extends SearchablePlace>(places: T[], sources: SearchSource[]): T[] {
  const wanted = new Set(sources)
  return places.filter((place) => wanted.has(place.source as SearchSource))
}

export const SEARCH_PAGE_SIZE = 24
export const SEARCH_MAX_PAGE = 20

/** Parse page/limit params. Invalid values return null so routes can 400. */
export function parseSearchPagination(pageValue: string | null, limitValue: string | null) {
  const page = pageValue === null ? 1 : Number(pageValue)
  const limit = limitValue === null ? SEARCH_PAGE_SIZE : Number(limitValue)
  if (!Number.isInteger(page) || page < 1 || page > SEARCH_MAX_PAGE) return null
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) return null
  return { page, limit, offset: (page - 1) * limit }
}

/** Remove current-page rows already seen on earlier pages (cross-source). */
export function excludePreviouslySeen<T extends SearchablePlace>(current: T[], prior: SearchablePlace[]): T[] {
  const deduped = dedupePlaces(current)
  if (!prior.length) return deduped
  const priorIds = new Set(prior.map((place) => place.id))
  const priorKeys = new Set<string>()
  for (const place of prior) {
    const name = normalizeCompanyName(place.company)
    const phone = normalizePhone(place.phone)
    const host = normalizeWebsiteHost(place.website)
    if (name && phone) priorKeys.add(`${name}|phone:${phone}`)
    if (name && !phone && host) priorKeys.add(`${name}|host:${host}`)
  }
  return deduped.filter((place) => {
    if (priorIds.has(place.id)) return false
    const name = normalizeCompanyName(place.company)
    const phone = normalizePhone(place.phone)
    const host = normalizeWebsiteHost(place.website)
    if (name && phone && priorKeys.has(`${name}|phone:${phone}`)) return false
    if (name && !phone && host && priorKeys.has(`${name}|host:${host}`)) return false
    return true
  })
}
