import type { SupabaseClient } from '@supabase/supabase-js'

export const DIRECTORY_COUNTRIES = ['Kenya', 'Uganda', 'Tanzania', 'Rwanda'] as const

export const DIRECTORY_CATEGORIES = [
  'Dental clinic',
  'Hospital or medical centre',
  'Pharmacy',
  'School',
  'College or training institute',
  'Hotel or restaurant',
  'Retail shop',
  'Real estate',
  'Construction',
  'Logistics and transport',
  'Professional services',
  'Agriculture',
  'Other',
] as const

export type BusinessListing = {
  id: string
  business_name: string
  category: string
  description: string
  town: string
  country: string
  address: string | null
  phone: string | null
  email: string
  website: string | null
  contact_name: string
  status: 'pending' | 'approved' | 'rejected'
  lead_id: string | null
  created_at: string
}

export const PUBLIC_LISTING_COLUMNS = 'id, business_name, category, description, town, country, address, phone, website, created_at'

export function directoryPlaceId(listingId: string) {
  return `directory:${listingId}`
}

/** Strips characters that carry meaning inside PostgREST `or()` filters and ilike patterns. */
export function sanitizeSearchTerm(value: string) {
  return value.replace(/[,()%*_\\:."']/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)
}

export function searchLocationTerms(value: string) {
  return value
    .split(/[;,|]+/)
    .flatMap((part) => sanitizeSearchTerm(part).split(/\s+/))
    .map((part) => part.trim())
    .filter(Boolean)
}

export function normalizeWebsite(value: string) {
  const trimmed = value.trim()
  if (!trimmed) return ''
  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
  try {
    const url = new URL(withProtocol)
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : ''
  } catch {
    return ''
  }
}

export function leadRowFromListing(listing: BusinessListing) {
  return {
    place_id: directoryPlaceId(listing.id),
    company: listing.business_name,
    industry: listing.category,
    location: `${listing.town}, ${listing.country}`,
    address: listing.address || `${listing.town}, ${listing.country}`,
    phone: listing.phone,
    website: listing.website,
    emails: [listing.email],
    contact_links: [],
    rating: null,
    reviews_count: 0,
    maps_url: null,
    source: 'directory',
    last_enriched_at: new Date().toISOString(),
  }
}

/** Approved directory businesses matching a lead search, shaped like the Google Places results. */
export async function searchDirectoryLeads(service: SupabaseClient, query: string, location: string, limit = 20, offset = 0) {
  const term = sanitizeSearchTerm(query)
  const placeTerms = searchLocationTerms(location)
  if (!term || !placeTerms.length) return []

  let search = service
    .from('business_listings')
    .select('id, business_name, category, description, town, country, address, phone, email, website, lead_id')
    .eq('status', 'approved')
    .or(`business_name.ilike.%${term}%,category.ilike.%${term}%,description.ilike.%${term}%`)

  for (const placeTerm of placeTerms) {
    search = search.or(`town.ilike.%${placeTerm}%,country.ilike.%${placeTerm}%,address.ilike.%${placeTerm}%`)
  }

  const { data: listings, error } = await search
    .order('created_at', { ascending: false })
    .order('id', { ascending: true })
    .range(offset, offset + limit - 1)
    .abortSignal(AbortSignal.timeout(6000))

  if (error) {
    console.error('[v0] directory search failed', { code: error.code, message: error.message })
    throw new Error('Business directory search failed.')
  }

  return (listings ?? []).map((listing) => ({
    id: directoryPlaceId(listing.id),
    place_id: directoryPlaceId(listing.id),
    company: listing.business_name,
    industry: listing.category,
    location: listing.address || `${listing.town}, ${listing.country}`,
    website: normalizeWebsite(listing.website ?? ''),
    phone: listing.phone ?? '',
    emails: [listing.email],
    contactLinks: [] as string[],
    rating: null,
    reviewsCount: 0,
    mapsUrl: '',
    initials: listing.business_name.split(/\s+/).filter(Boolean).slice(0, 2).map((word: string) => word[0]).join('').toUpperCase() || 'BD',
    reason: 'Listed in the Alghahim business directory and opted in to be contacted.',
    gap: listing.website ? 'Directory listing' : 'No website found',
    source: 'directory' as const,
  }))
}
