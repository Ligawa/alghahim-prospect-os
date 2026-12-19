import { unstable_cache } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { claimUsage, getWorkspaceEntitlements, getWorkspaceBillingState, upgradeRequired } from '@/lib/entitlements'
import { safeFetchText } from '@/lib/ssrf'
import { maskPlaceContact } from '@/lib/dataset-metering'
import { searchDirectoryLeads } from '@/lib/directory'
import { searchImportedBusinesses } from '@/lib/imported-businesses'
import { dedupePlaces, excludePreviouslySeen, parseSearchPagination, parseSourcesParam, type SearchSource } from '@/lib/search-utils'
import { hasActiveDatasetFilter, parseDatasetFilters, type DatasetFilters } from '@/lib/dataset-filters'

export const DATASET_FILTER_NOTE = 'Filters apply to the East Africa dataset.'

const GOOGLE_PAGE_SIZE = 20
const GOOGLE_TIMEOUT_MS = 7000
const ENRICH_TIMEOUT_MS = 2500
const SEARCH_CACHE_SECONDS = 300

type Place = {
  id: string
  place_id?: string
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
  /** Named contact person from the East Africa dataset row, where published. */
  contactPerson?: string | null
}

type GoogleSearchResult = { places: Place[]; priorPlaces: Place[]; fetchedPages: number; hasMore: boolean }

function getInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'LE'
}

function absoluteUrl(value: string, base: string) {
  try { return new URL(value, base).toString() } catch { return '' }
}

async function enrichWebsite(website: string) {
  if (!website) return { emails: [], contactLinks: [] as string[] }
  // H6: websiteUri is third-party data — validate host/redirects, cap bytes.
  const response = await safeFetchText(website, { maxBytes: 800_000, timeoutMs: ENRICH_TIMEOUT_MS, headers: { 'User-Agent': 'AlghahimProspect/1.0 contact-discovery' } })
  if (!response.ok || !response.contentType.includes('text/html')) return { emails: [], contactLinks: [] as string[] }
  const html = response.text
  const base = response.finalUrl || website
  const emails = [...new Set((html.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi) ?? []).map((email) => email.toLowerCase()).filter((email) => !email.endsWith('.png') && !email.endsWith('.jpg')))].slice(0, 5)
  const links = [...html.matchAll(/<a[^>]+href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)].map((match) => ({ href: absoluteUrl(match[1], base), text: match[2].replace(/<[^>]+>/g, ' ').toLowerCase() })).filter(({ href, text }) => /contact|about|facebook\.com|instagram\.com|linkedin\.com|whatsapp|mailto:/i.test(`${href} ${text}`)).map(({ href }) => href).filter(Boolean)
  return { emails, contactLinks: [...new Set(links)].slice(0, 8) }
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
  return { id: String(place.id ?? ''), company: name, industry, location: address, website, phone: String(place.nationalPhoneNumber ?? place.internationalPhoneNumber ?? ''), emails: contact.emails, contactLinks: contact.contactLinks, rating, reviewsCount, mapsUrl: String(place.googleMapsUri ?? ''), initials: getInitials(name), reason: rating === null ? 'A local business worth qualifying for your next outreach campaign.' : `${rating.toFixed(1)} rating across ${reviewsCount.toLocaleString()} public reviews.`, gap, source: 'google' }
}

const fieldMask = 'places.id,places.displayName,places.formattedAddress,places.types,places.websiteUri,places.nationalPhoneNumber,places.internationalPhoneNumber,places.rating,places.userRatingCount,places.googleMapsUri,nextPageToken'

async function fetchPlaces(apiKey: string, textQuery: string, pageToken?: string) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), GOOGLE_TIMEOUT_MS)
  try {
    const response = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': fieldMask }, body: JSON.stringify({ textQuery, pageSize: GOOGLE_PAGE_SIZE, languageCode: 'en', ...(pageToken ? { pageToken } : {}) }), signal: controller.signal, cache: 'no-store' })
    if (!response.ok) throw new Error(`Google Places returned ${response.status}`)
    return await response.json()
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Google Places request timed out.')
    throw error
  } finally {
    clearTimeout(timeout)
  }
}

const cachedImportedSearch = unstable_cache(
  async (query: string, location: string, limit: number, filtersJson: string, offset: number) =>
    searchImportedBusinesses(createServiceClient(), query, location, limit, JSON.parse(filtersJson) as DatasetFilters, offset),
  ['east-africa-import-search-v3'],
  { revalidate: SEARCH_CACHE_SECONDS },
)

const cachedDirectorySearch = unstable_cache(
  async (query: string, location: string, limit: number, offset: number) => searchDirectoryLeads(createServiceClient(), query, location, limit, offset),
  ['business-directory-search-v3'],
  { revalidate: SEARCH_CACHE_SECONDS },
)

const cachedGoogleSearch = unstable_cache(
  async (query: string, location: string, limit: number, page: number): Promise<GoogleSearchResult> => {
    const apiKey = process.env.GOOGLE_MAPS_API_KEY
    if (!apiKey) return { places: [], priorPlaces: [], fetchedPages: 0, hasMore: false }
    let pageToken: string | undefined
    let priorPlaces: Place[] = []
    // Places text search returns at most about three pages; walk the token
    // chain to the requested page, enriching only that page. Earlier pages
    // are kept lightweight for cross-page dedupe.
    for (let current = 1; current <= Math.min(page, 3); current++) {
      const data = await fetchPlaces(apiKey, `${query} in ${location}`, pageToken)
      const uniquePlaces = [...new Map((Array.isArray(data.places) ? data.places : []).filter((place: any) => place?.id).map((place: any) => [place.id, place])).values()]
      pageToken = typeof data.nextPageToken === 'string' ? data.nextPageToken : undefined
      if (current < page) {
        priorPlaces = [...priorPlaces, ...uniquePlaces.map((place: any) => ({ id: String(place.id), company: String(place.displayName?.text ?? ''), industry: '', location: String(place.formattedAddress ?? ''), website: String(place.websiteUri ?? ''), phone: String(place.nationalPhoneNumber ?? place.internationalPhoneNumber ?? ''), emails: [], contactLinks: [], rating: null, reviewsCount: 0, mapsUrl: '', initials: '', reason: '', gap: '', source: 'google' as const }))]
        if (!pageToken) return { places: [], priorPlaces, fetchedPages: current, hasMore: false }
        continue
      }
      const places = await Promise.all(uniquePlaces.slice(0, Math.min(limit, GOOGLE_PAGE_SIZE)).map(normalizePlace))
      return { places, priorPlaces, fetchedPages: current, hasMore: Boolean(pageToken) }
    }
    return { places: [], priorPlaces, fetchedPages: 3, hasMore: false }
  },
  ['google-places-search-v3'],
  { revalidate: SEARCH_CACHE_SECONDS },
)

export async function GET(request: NextRequest) {
  // Business details are the product (Wilson, 11 Dec 2026): dataset,
  // directory and Places results require a signed-in user with an active
  // workspace. No signed-out browse/search/API access, whatever the proxy
  // configuration — this route checks for itself.
  const authClient = await createServerClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('workspace_id').eq('user_id', user.id).limit(1).maybeSingle()
  if (!membership?.workspace_id) {
    return NextResponse.json({ error: 'Join or create a workspace to search businesses.' }, { status: 403 })
  }
  const billing = await getWorkspaceBillingState(service, membership.workspace_id)
  if (billing.suspended) {
    return NextResponse.json({ error: 'Your workspace plan is suspended. Renew billing to search businesses.' }, { status: 403 })
  }
  const plan = await getWorkspaceEntitlements(service, membership.workspace_id)
  const params = request.nextUrl.searchParams
  const query = params.get('query')?.trim()
  const location = params.get('location')?.trim()
  const pagination = parseSearchPagination(params.get('page'), params.get('limit'))
  if (!pagination) return NextResponse.json({ error: 'Invalid page or limit. Use page 1-20 and limit 1-50.' }, { status: 400 })
  const { page, limit, offset } = pagination
  const sources = parseSourcesParam(params.get('sources'))
  const filters = parseDatasetFilters(params)
  // Dataset filters (category, country, region, city, has-email and the
  // size proxies) can only be honoured by the East Africa dataset —
  // Google Places and directory results carry no category or has-email
  // field. When any filter is active the search therefore runs
  // dataset-only, so the plan's acceptance ("Category = Schools, Country =
  // Kenya, Has email = Yes returns only Kenyan schools with an email") is
  // not violated by unfiltered Google rows. With no filter active the
  // search behaves exactly as before.
  const filtersActive = hasActiveDatasetFilter(filters)
  const effectiveSources: SearchSource[] = filtersActive ? ['east_africa_dataset'] : sources
  const filterNote = filtersActive ? DATASET_FILTER_NOTE : undefined
  if (!query || query.length < 2) return NextResponse.json({ error: 'Enter a business type or keyword.' }, { status: 400 })
  if (!location || location.length < 2) return NextResponse.json({ error: 'Enter a city, region, or country.' }, { status: 400 })
  if (query.length > 120 || location.length > 120) return NextResponse.json({ error: 'Search inputs are too long.' }, { status: 400 })
  // M7: claim quota only after inputs validate — invalid requests must
  // not burn the daily search allowance.
  // Pagination continues the same search, so only page 1 claims the daily
  // search allowance. Page is capped (20) to bound dataset enumeration.
  if (page === 1) {
    const usage = await claimUsage(service, membership.workspace_id, 'searches', 1, plan.searchesPerDay, 1)
    if (!usage.allowed) return usage.unavailable
      ? NextResponse.json({ error: 'Search metering is temporarily unavailable. Please retry shortly.' }, { status: 503 })
      : upgradeRequired(`${plan.label} includes ${plan.searchesPerDay} prospect searches per day and you have used them all.`)
  }

  const runImported = effectiveSources.includes('east_africa_dataset')
  const runDirectory = effectiveSources.includes('directory')
  const runGoogle = effectiveSources.includes('google')
  const fetchLimit = limit + 41 // buffer for cross-source dedupe + hasMore probe
  const googlePromise = runGoogle && process.env.GOOGLE_MAPS_API_KEY
    ? cachedGoogleSearch(query, location, limit, page)
    : Promise.resolve<GoogleSearchResult>({ places: [], priorPlaces: [], fetchedPages: 0, hasMore: false })
  const [importedResult, directoryResult, googleResult, priorImportedResult, priorDirectoryResult] = await Promise.allSettled([
    runImported ? cachedImportedSearch(query, location, fetchLimit, JSON.stringify(filters), offset) : Promise.resolve([] as Place[]),
    runDirectory ? cachedDirectorySearch(query, location, fetchLimit, offset) : Promise.resolve([] as Place[]),
    googlePromise,
    runImported && page > 1 ? cachedImportedSearch(query, location, offset, JSON.stringify(filters), 0) : Promise.resolve([] as Place[]),
    runDirectory && page > 1 ? cachedDirectorySearch(query, location, offset, 0) : Promise.resolve([] as Place[]),
  ])

  const warnings: string[] = []
  const importedPlaces = importedResult.status === 'fulfilled' ? importedResult.value as Place[] : []
  const directoryPlaces = directoryResult.status === 'fulfilled' ? directoryResult.value as Place[] : []
  const googleSearch = googleResult.status === 'fulfilled' ? googleResult.value : { places: [], priorPlaces: [], fetchedPages: 0, hasMore: false }
  if (importedResult.status === 'rejected') {
    console.error('[v0] East Africa dataset search failed', importedResult.reason)
    warnings.push('The East Africa dataset could not be searched.')
  }
  if (directoryResult.status === 'rejected') {
    console.error('[v0] business directory search failed', directoryResult.reason)
    warnings.push('The business directory could not be searched.')
  }
  if (runGoogle && !process.env.GOOGLE_MAPS_API_KEY) {
    // Never silently dataset-only: if Google was requested but no key is
    // configured, say so instead of returning googleCount 0 with no note.
    warnings.push('Google Places is not configured on this deployment, so only the dataset and directory were searched.')
  }
  if (googleResult.status === 'rejected') {
    console.error('[v0] Google Places search failed', googleResult.reason)
    warnings.push('Google Places timed out or is temporarily unavailable.')
  }

  // One business can be listed in several sources (dataset + Google, or
  // directory + Google). Collapse identical rows before display, keeping the
  // dataset row when a business appears twice. Distinct branches of a chain
  // (different phones) are kept.
  const priorPlaces = [
    ...(priorImportedResult.status === 'fulfilled' ? priorImportedResult.value as Place[] : []),
    ...(priorDirectoryResult.status === 'fulfilled' ? priorDirectoryResult.value as Place[] : []),
    ...googleSearch.priorPlaces,
  ]
  const deduped = excludePreviouslySeen([...importedPlaces, ...directoryPlaces, ...googleSearch.places], priorPlaces)
  // Each source contributes up to `limit` new rows; the UI pages through
  // the loaded set and Load more fetches the next server page. No exact
  // matching total is returned (Wilson count rule) — hasMore only.
  const matches = [
    ...deduped.filter((place) => place.source === 'east_africa_dataset').slice(0, limit),
    ...deduped.filter((place) => place.source === 'directory').slice(0, limit),
    ...deduped.filter((place) => place.source === 'google').slice(0, limit),
  ]
  const hasMore = importedPlaces.length > limit || directoryPlaces.length > limit || googleSearch.hasMore
  if (!matches.length && warnings.length) {
    return NextResponse.json({ error: `Prospect search could not complete. ${warnings.join(' ')}` }, { status: 503 })
  }

  if (!matches.length) {
    return NextResponse.json({ places: [], total: 0, page, pageSize: limit, nextPage: null, datasetCount: 0, directoryCount: 0, googleCount: 0, fetchedPages: googleSearch.fetchedPages, hasMore: false, warnings, ...(filterNote ? { filterNote } : {}) })
  }

  const supabase = createServiceClient()
  const leadRows = matches.map((place) => ({
    place_id: place.place_id ?? place.id,
    company: place.company,
    industry: place.industry,
    location: place.location,
    address: place.location || null,
    phone: place.phone || null,
    website: place.website || null,
    emails: place.emails ?? [],
    contact_links: place.contactLinks ?? [],
    rating: place.rating,
    reviews_count: place.reviewsCount ?? 0,
    maps_url: place.mapsUrl || null,
    source: place.source === 'east_africa_dataset' ? 'east_africa_dataset' : place.source === 'directory' ? 'directory' : 'google_places',
    last_enriched_at: new Date().toISOString(),
  }))
  const { data: persistedRows, error: persistError } = await supabase.from('leads').upsert(leadRows, { onConflict: 'place_id' }).select('place_id')
  if (persistError) {
    console.error('[v0] search result persistence failed', { code: persistError.code, message: persistError.message })
    return NextResponse.json({ error: 'Search found businesses, but could not prepare them for saving. Please retry.' }, { status: 503 })
  }

  const persistedIds = new Set((persistedRows ?? []).map((row) => row.place_id))
  const places = matches.filter((place) => persistedIds.has(place.place_id ?? place.id)).map((place) => maskPlaceContact(place))
  if (places.length < matches.length) warnings.push('Some results could not be prepared and were omitted.')

  return NextResponse.json({
    places,
    total: places.length,
    datasetCount: places.filter((place) => place.source === 'east_africa_dataset').length,
    directoryCount: places.filter((place) => place.source === 'directory').length,
    googleCount: places.filter((place) => place.source === 'google').length,
    page,
    pageSize: limit,
    nextPage: hasMore ? page + 1 : null,
    fetchedPages: googleSearch.fetchedPages,
    hasMore,
    warnings,
    ...(filterNote ? { filterNote } : {}),
  })
}
