import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { searchDirectoryLeads } from '@/lib/directory'
import { searchImportedBusinesses } from '@/lib/imported-businesses'

const GOOGLE_PAGE_SIZE = 20
const MAX_RESULTS = 300
const ENRICH_TIMEOUT_MS = 3500

type Place = {
  id: string
  company: string
  industry: string
  location: string
  website: string
  phone: string
  emails: string[]
  contactLinks: string[]
  rating: number | null
  reviewsCount: number
  mapsUrl: string
  initials: string
  reason: string
  gap: string
  source?: 'east_africa_dataset' | 'directory' | 'google'
}

function getInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'LE'
}

function absoluteUrl(value: string, base: string) {
  try { return new URL(value, base).toString() } catch { return '' }
}

async function enrichWebsite(website: string) {
  if (!website) return { emails: [], contactLinks: [] as string[] }
  try {
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), ENRICH_TIMEOUT_MS)
    const response = await fetch(website, { signal: controller.signal, headers: { 'User-Agent': 'AlghahimProspect/1.0 contact-discovery' }, cache: 'no-store' })
    clearTimeout(timeout)
    const contentType = response.headers.get('content-type') ?? ''
    if (!response.ok || !contentType.includes('text/html')) return { emails: [], contactLinks: [] as string[] }
    const html = (await response.text()).slice(0, 800_000)
    const emails = [...new Set((html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((email) => email.toLowerCase()).filter((email) => !email.endsWith('.png') && !email.endsWith('.jpg')))].slice(0, 5)
    const links = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((match) => ({ href: absoluteUrl(match[1], website), text: match[2].replace(/<[^>]+>/g, ' ').toLowerCase() })).filter(({ href, text }) => /contact|about|facebook\.com|instagram\.com|linkedin\.com|whatsapp|mailto:/i.test(`${href} ${text}`)).map(({ href }) => href).filter(Boolean)
    return { emails, contactLinks: [...new Set(links)].slice(0, 8) }
  } catch { return { emails: [], contactLinks: [] as string[] } }
}

async function normalizePlace(place: any): Promise<Place> {
  const name = String(place.displayName?.text ?? 'Unknown business')
  const address = String(place.formattedAddress ?? 'Location unavailable')
  const types = Array.isArray(place.types) ? place.types.filter((type: string) => !type.endsWith('_service')).slice(0, 2) : []
  const industry = types.length ? types.map((type: string) => type.replaceAll('_', ' ')).join(' · ') : 'Local business'
  const rating = typeof place.rating === 'number' ? place.rating : null
  const reviewsCount = Number(place.userRatingCount ?? 0)
  const website = String(place.websiteUri ?? '')
  const contact = await enrichWebsite(website)
  const gap = !website ? 'No website found' : rating !== null && rating < 4 ? 'Reputation opportunity' : 'Growth opportunity'
  return { id: String(place.id ?? ''), company: name, industry, location: address, website, phone: String(place.nationalPhoneNumber ?? place.internationalPhoneNumber ?? ''), emails: contact.emails, contactLinks: contact.contactLinks, rating, reviewsCount, mapsUrl: String(place.googleMapsUri ?? ''), initials: getInitials(name), reason: rating === null ? 'A local business worth qualifying for your next outreach campaign.' : `${rating.toFixed(1)} rating across ${reviewsCount.toLocaleString()} public reviews.`, gap }
}

const fieldMask = 'places.id,places.displayName,places.formattedAddress,places.types,places.websiteUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.rating,places.userRatingCount,places.googleMapsUri,nextPageToken'

async function fetchPlaces(apiKey: string, textQuery: string, pageToken?: string) {
  const response = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fieldMask }, body: JSON.stringify({ textQuery, pageSize: GOOGLE_PAGE_SIZE, languageCode: 'en', ...(pageToken ? { pageToken } : {}) }), cache: 'no-store' })
  if (!response.ok) throw new Error(`Google Places returned ${response.status}`)
  return response.json()
}

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const query = params.get('query')?.trim()
  const location = params.get('location')?.trim()
  const requestedLimit = Number(params.get('limit') ?? '20')
  const limit = Number.isInteger(requestedLimit) ? Math.min(Math.max(requestedLimit, 20), MAX_RESULTS) : 20
  if (!query || query.length < 2) return NextResponse.json({ error: 'Enter a business type or keyword.' }, { status: 400 })
  if (!location || location.length < 2) return NextResponse.json({ error: 'Enter a city, region, or country.' }, { status: 400 })
  if (query.length > 120 || location.length > 120) return NextResponse.json({ error: 'Search inputs are too long.' }, { status: 400 })

  const supabase = createServiceClient()
  const apiKey = process.env.GOOGLE_MAPS_API_KEY
  const [importedPlaces, directoryPlaces] = await Promise.all([
    searchImportedBusinesses(supabase, query, location, limit),
    searchDirectoryLeads(supabase, query, location),
  ])

  let googlePlaces: Place[] = []
  let pageCount = 0
  let pageToken: string | undefined
  if (apiKey) {
    try {
      const results: any[] = []
      do {
        const data = await fetchPlaces(apiKey, `${query} in ${location}`, pageToken)
        if (Array.isArray(data.places)) results.push(...data.places)
        pageToken = data.nextPageToken
        pageCount += 1
        if (pageToken && results.length < limit) await new Promise((resolve) => setTimeout(resolve, 2200))
      } while (pageToken && results.length < limit && pageCount < 3)
      const uniqueResults = [...new Map(results.filter((place) => place?.id).map((place) => [place.id, place])).values()]
      googlePlaces = await Promise.all(uniqueResults.slice(0, limit).map(normalizePlace))
    } catch (error) {
      console.error('[v0] Google Places search failed:', error)
    }
  }

  let savedImportedPlaces: Place[] = []
  if (importedPlaces.length) {
    const rows = importedPlaces.map((place) => ({
      place_id: place.place_id,
      company: place.company,
      industry: place.industry,
      location: place.location,
      address: place.location || null,
      phone: place.phone || null,
      website: place.website || null,
      emails: place.emails,
      contact_links: place.contactLinks,
      rating: null,
      reviews_count: 0,
      maps_url: null,
      source: 'east_africa_dataset',
      last_enriched_at: new Date().toISOString(),
    }))
    const { data, error } = await supabase.from('leads').upsert(rows, { onConflict: 'place_id' }).select('place_id')
    if (error) console.error('[v0] imported lead persistence failed', error)
    else {
      const persistedIds = new Set((data ?? []).map((row) => row.place_id))
      savedImportedPlaces = importedPlaces.filter((place) => persistedIds.has(place.place_id)).map((place) => ({ ...place, source: 'east_africa_dataset' as const }))
    }
  }

  if (googlePlaces.length) {
    const { error } = await supabase.from('leads').upsert(googlePlaces.map((place) => ({ place_id: place.id, company: place.company, industry: place.industry, location: place.location, address: place.location, phone: place.phone || null, website: place.website || null, emails: place.emails, contact_links: place.contactLinks, rating: place.rating, reviews_count: place.reviewsCount, maps_url: place.mapsUrl, source: 'google_places', last_enriched_at: new Date().toISOString() })), { onConflict: 'place_id' })
    if (error) console.error('[v0] lead persistence failed', error)
  }

  const places = [...savedImportedPlaces, ...directoryPlaces, ...googlePlaces.map((place) => ({ ...place, source: 'google' as const }))].slice(0, limit)
  const visibleDatasetCount = places.filter((place) => place.source === 'east_africa_dataset').length
  const visibleDirectoryCount = places.filter((place) => place.source === 'directory').length
  const visibleGoogleCount = places.filter((place) => place.source === 'google').length
  return NextResponse.json({ places, total: places.length, datasetCount: visibleDatasetCount, directoryCount: visibleDirectoryCount, googleCount: visibleGoogleCount, fetchedPages: pageCount, hasMore: Boolean(pageToken), nextPageToken: pageToken ?? null })
}
