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

/** Kenyan numbers in +254 / 254 / 0 formats collapse to the same 9-digit key. */
export function normalizePhone(value: string | null | undefined): string {
  const digits = (value ?? '').replace(/\D/g, '')
  if (digits.length === 12 && digits.startsWith('254')) return digits.slice(3)
  if (digits.length === 10 && digits.startsWith('0')) return digits.slice(1)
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
  const seenPhones = new Set<string>()
  const seenHosts = new Set<string>()
  const kept: T[] = []
  for (const place of ordered) {
    const name = normalizeCompanyName(place.company)
    if (!name) {
      kept.push(place)
      continue
    }
    const phone = normalizePhone(place.phone)
    const host = normalizeWebsiteHost(place.website)
    const phoneKey = phone ? `${name}|phone:${phone}` : ''
    const hostKey = host ? `${name}|host:${host}` : ''
    const duplicate =
      (phoneKey && seenPhones.has(phoneKey)) ||
      (!phoneKey && hostKey && seenHosts.has(hostKey))
    if (duplicate) continue
    if (phoneKey) seenPhones.add(phoneKey)
    if (hostKey) seenHosts.add(hostKey)
    kept.push(place)
  }
  return kept
}

/** Keep only results from the requested sources. */
export function filterPlacesBySource<T extends SearchablePlace>(places: T[], sources: SearchSource[]): T[] {
  const wanted = new Set(sources)
  return places.filter((place) => wanted.has(place.source as SearchSource))
}
