import { unstable_cache } from 'next/cache'
import { NextRequest, NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getDatasetFilterOptions } from '@/lib/imported-businesses'
import { DATASET_FILTER_MAX_LENGTH } from '@/lib/dataset-filters'
import { claimUsage, getWorkspaceBillingState } from '@/lib/entitlements'

const FILTERS_CACHE_SECONDS = 300

const cachedFilterOptions = unstable_cache(
  async (country: string, region: string) =>
    getDatasetFilterOptions(createServiceClient(), {
      ...(country ? { country } : {}),
      ...(region ? { region } : {}),
    }),
  ['dataset-filter-options-v2'],
  { revalidate: FILTERS_CACHE_SECONDS },
)

/**
 * GET /api/dataset/filters — distinct filter values with counts for the
 * East Africa dataset: { categories, countries, regions, cities }, each
 * [{ value, count }] ordered by count desc.
 *
 * Cascading: ?country= narrows the region list to that country, and
 * ?region= narrows the city list to that region. Signed-in workspace
 * members only (Wilson, 11 Dec 2026 — dataset details are the product).
 * A DB failure returns
 * 503 with an honest message, never a stack trace.
 */
export async function GET(request: NextRequest) {
  const authClient = await createServerClient()
  const { data: { user } } = await authClient.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { data: membership } = await createServiceClient()
    .from('workspace_members').select('workspace_id').eq('user_id', user.id).limit(1).maybeSingle()
  if (!membership?.workspace_id) return NextResponse.json({ error: 'Join or create a workspace first.' }, { status: 403 })
  const service = createServiceClient()
  const billing = await getWorkspaceBillingState(service, membership.workspace_id)
  if (billing.suspended) return NextResponse.json({ error: 'Your workspace plan is suspended.' }, { status: 403 })
  const params = request.nextUrl.searchParams
  const country = (params.get('country') ?? '').trim().slice(0, DATASET_FILTER_MAX_LENGTH)
  const region = (params.get('region') ?? '').trim().slice(0, DATASET_FILTER_MAX_LENGTH)
  // M7: junk values must not bypass the cache into a full-table scan.
  const placePattern = /^[\p{L}][\p{L} .'-]{0,59}$/u
  if ((country && !placePattern.test(country)) || (region && !placePattern.test(region))) {
    return NextResponse.json({ error: 'Unknown country or region.' }, { status: 400 })
  }
  const claim = await claimUsage(service, membership.workspace_id, 'dataset_filters', 1, 300, 1)
  if (!claim.allowed) return NextResponse.json({ error: 'Too many filter requests today. Please retry tomorrow.' }, { status: 429 })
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
