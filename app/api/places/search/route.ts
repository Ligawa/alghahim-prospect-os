import { NextRequest, NextResponse } from 'next/server'

const MAX_RESULTS = 20

type Place = {
  id: string
  company: string
  industry: string
  location: string
  website: string
  phone: string
  rating: number | null
  reviewsCount: number
  mapsUrl: string
  initials: string
  reason: string
  gap: string
}

function getInitials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]).join('').toUpperCase() || 'LE'
}

function normalizePlace(place: any): Place {
  const name = String(place.displayName?.text ?? 'Unknown business')
  const address = String(place.formattedAddress ?? 'Location unavailable')
  const types = Array.isArray(place.types) ? place.types.filter((type: string) => !type.endsWith('_service')).slice(0, 2) : []
  const industry = types.length ? types.map((type: string) => type.replaceAll('_', ' ')).join(' · ') : 'Local business'
  const rating = typeof place.rating === 'number' ? place.rating : null
  const reviewsCount = Number(place.userRatingCount ?? 0)
  const gap = !place.websiteUri ? 'No website found' : rating !== null && rating < 4 ? 'Reputation opportunity' : 'Growth opportunity'
  return {
    id: String(place.id ?? ''),
    company: name,
    industry,
    location: address,
    website: String(place.websiteUri ?? ''),
    phone: String(place.nationalPhoneNumber ?? ''),
    rating,
    reviewsCount,
    mapsUrl: String(place.googleMapsUri ?? ''),
    initials: getInitials(name),
    reason: rating === null ? 'A local business worth qualifying for your next outreach campaign.' : `${rating.toFixed(1)} rating across ${reviewsCount.toLocaleString()} public reviews.`,
    gap,
  }
}

export async function GET(request: NextRequest) {
  const apiKey = process.env.GOOGLE_MAPS_API_KEY
  if (!apiKey) return NextResponse.json({ error: 'Google Places is not configured.' }, { status: 503 })
  const params = request.nextUrl.searchParams
  const query = params.get('query')?.trim()
  const location = params.get('location')?.trim()
  if (!query || query.length < 2) return NextResponse.json({ error: 'Enter a business type or keyword.' }, { status: 400 })
  if (!location || location.length < 2) return NextResponse.json({ error: 'Enter a city, region, or country.' }, { status: 400 })
  if (query.length > 120 || location.length > 120) return NextResponse.json({ error: 'Search inputs are too long.' }, { status: 400 })

  const textQuery = `${query} in ${location}`
  const response = await fetch('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.types,places.websiteUri,places.nationalPhoneNumber,places.rating,places.userRatingCount,places.googleMapsUri',
    },
    body: JSON.stringify({ textQuery, pageSize: MAX_RESULTS, languageCode: 'en' }),
    cache: 'no-store',
  })
  if (!response.ok) {
    console.error('[v0] Google Places search failed:', response.status)
    return NextResponse.json({ error: 'Google Places could not complete this search.' }, { status: 502 })
  }
  const data = await response.json()
  return NextResponse.json({ places: Array.isArray(data.places) ? data.places.map(normalizePlace) : [] })
}
