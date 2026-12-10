import { unstable_cache } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { getDatasetFilterOptions } from '@/lib/imported-businesses'
import { DATASET_FILTER_MAX_LENGTH } from '@/lib/dataset-filters'

const FILTERS_CACHE_SECONDS = 300

const cachedFilterOptions = unstable_cache(
  async (country: string, region: string) =>
    getDatasetFilterOptions(createServiceClient(), {
      ...(country ? { country } : {}),
      ...(region ? { region } : {}),
    }),
  ['dataset-filter-options-v1'],
  { revalidate: FILTERS_CACHE_SECONDS },
)

/**
 * GET /api/dataset/filters — distinct filter values with counts for the
 * East Africa dataset: { categories, countries, regions, cities }, each
 * [{ value, count }] ordered by count desc.
 *
 * Cascading: ?country= narrows the region list to that country, and
 * ?region= narrows the city list to that region. Read-only, same pattern
 * as the search route (service client, no user auth). A DB failure returns
 * 503 with an honest message, never a stack trace.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams
  const country = (params.get('country') ?? '').trim().slice(0, DATASET_FILTER_MAX_LENGTH)
  const region = (params.get('region') ?? '').trim().slice(0, DATASET_FILTER_MAX_LENGTH)
  try {
    const options = await cachedFilterOptions(country, region)
    return NextResponse.json(options)
  } catch {
    console.error('[v0] dataset filter options failed')
    return NextResponse.json(
      { error: 'Dataset filter options are temporarily unavailable. Please retry.' },
      { status: 503 },
    )
  }
}
