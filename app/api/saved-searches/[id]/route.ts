import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { fetchOwnedSavedSearch, listNotFound, listStoreError, normalizeListName, validateListName } from '@/lib/lists'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid saved search id is required.' }, { status: 400 })

  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Search details are required.' }, { status: 400 })

  const nameError = validateListName(body.name)
  if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const saved = await fetchOwnedSavedSearch(auth.service, auth.user.id, id)
    if (!saved) return listNotFound('saved search')

    const { data, error } = await auth.service
      .from('saved_searches')
      .update({ name: normalizeListName(body.name as string), updated_at: new Date().toISOString() })
      .eq('id', id)
      .select('id, name, query, filters, updated_at')
      .maybeSingle()
    if (error) return listStoreError(error, 'The saved search could not be renamed.')
    if (!data) return NextResponse.json({ error: 'The saved search could not be renamed.' }, { status: 500 })
    return NextResponse.json({ savedSearch: { id: data.id, name: data.name, query: data.query, filters: data.filters, updatedAt: data.updated_at } })
  } catch (reason) {
    console.error('[saved-searches] failed to rename saved search', reason)
    return NextResponse.json({ error: 'The saved search could not be renamed.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid saved search id is required.' }, { status: 400 })

  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const saved = await fetchOwnedSavedSearch(auth.service, auth.user.id, id)
    if (!saved) return listNotFound('saved search')

    const { error } = await auth.service.from('saved_searches').delete().eq('id', id)
    if (error) return listStoreError(error, 'The saved search could not be deleted.')
    return NextResponse.json({ deleted: true })
  } catch (reason) {
    console.error('[saved-searches] failed to delete saved search', reason)
    return NextResponse.json({ error: 'The saved search could not be deleted.' }, { status: 500 })
  }
}
