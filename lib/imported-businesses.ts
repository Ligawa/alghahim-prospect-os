import type { SupabaseClient } from '@supabase/supabase-js'
import { normalizeWebsite, sanitizeSearchTerm, searchLocationTerms } from '@/lib/directory'

export async function searchImportedBusinesses(service: SupabaseClient, query: string, location: string, limit = 300) {
  const term = sanitizeSearchTerm(query)
  const placeTerms = searchLocationTerms(location)
  if (!term || !placeTerms.length) return []

  let search = service
    .from('imported_businesses')
    .select('dataset_key, business_name, email, phone, social_media, country, region, city, locality, category, expertise, website, contact_person, source_url')
    .or(`business_name.ilike.%${term}%,category.ilike.%${term}%,expertise.ilike.%${term}%`)

  for (const placeTerm of placeTerms) {
    search = search.or(`city.ilike.%${placeTerm}%,region.ilike.%${placeTerm}%,country.ilike.%${placeTerm}%,locality.ilike.%${placeTerm}%`)
  }

  const { data, error } = await search
    .order('business_name', { ascending: true })
    .limit(limit)
    .abortSignal(AbortSignal.timeout(6000))

  if (error) {
    console.error('[v0] imported business search failed', { code: error.code, message: error.message })
    throw new Error('East Africa dataset search failed.')
  }

  return (data ?? []).map((business) => {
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
  })
}
