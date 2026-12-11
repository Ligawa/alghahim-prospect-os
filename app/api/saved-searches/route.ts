import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import {
  buildSavedSearchFilters,
  listStoreError,
  normalizeListName,
  parseSavedSearchFilters,
  validateListName,
} from '@/lib/lists'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const { data, error } = await auth.service
      .from('saved_searches')
      .select('id, name, query, filters, updated_at')
      .eq('user_id', auth.user.id)
      .order('updated_at', { ascending: false })
    if (error) return listStoreError(error, 'Saved searches could not be loaded.')
    return NextResponse.json({
      savedSearches: (data ?? []).map((row) => ({
        id: row.id,
        name: row.name,
        query: row.query,
        filters: row.filters,
        updatedAt: row.updated_at,
      })),
    })
  } catch (reason) {
    console.error('[saved-searches] failed to load saved searches', reason)
    return NextResponse.json({ error: 'Saved searches could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Search details are required.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const nameError = validateListName(body.name)
  if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
  const query = typeof body.query === 'string' ? body.query.trim().slice(0, 500) : ''
  // The filters column stores the §3.2 filter set plus the location, as JSON.
  const { location, filters } = parseSavedSearchFilters(body.filters)

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { data, error } = await auth.service
      .from('saved_searches')
      .insert({
        user_id: auth.user.id,
        name: normalizeListName(body.name as string),
        query,
        filters: buildSavedSearchFilters({ query, location, filters }),
      })
      .select('id, name, query, filters, updated_at')
      .maybeSingle()
    if (error) return listStoreError(error, 'The search could not be saved.')
    if (!data) return NextResponse.json({ error: 'The search could not be saved.' }, { status: 500 })
    return NextResponse.json(
      { savedSearch: { id: data.id, name: data.name, query: data.query, filters: data.filters, updatedAt: data.updated_at } },
      { status: 201 },
    )
  } catch (reason) {
    console.error('[saved-searches] failed to save search', reason)
    return NextResponse.json({ error: 'The search could not be saved.' }, { status: 500 })
  }
}
