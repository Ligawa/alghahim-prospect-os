import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { listStoreError, normalizeListName, validateListName } from '@/lib/lists'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const { data: lists, error } = await auth.service
      .from('prospect_lists')
      .select('id, name, description, updated_at')
      .eq('user_id', auth.user.id)
      .order('updated_at', { ascending: false })
    if (error) return listStoreError(error, 'Lists could not be loaded.')

    const listIds = (lists ?? []).map((list) => list.id as string)
    const counts = new Map<string, number>()
    if (listIds.length) {
      const { data: members, error: membersError } = await auth.service
        .from('prospect_list_members')
        .select('list_id')
        .in('list_id', listIds)
      if (membersError) return listStoreError(membersError, 'Lists could not be loaded.')
      for (const member of members ?? []) {
        const listId = member.list_id as string
        counts.set(listId, (counts.get(listId) ?? 0) + 1)
      }
    }

    return NextResponse.json({
      lists: (lists ?? []).map((list) => ({
        id: list.id,
        name: list.name,
        description: list.description,
        memberCount: counts.get(list.id as string) ?? 0,
        updatedAt: list.updated_at,
      })),
    })
  } catch (reason) {
    console.error('[lists] failed to load lists', reason)
    return NextResponse.json({ error: 'Lists could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'List details are required.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const nameError = validateListName(body.name)
  if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : null

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { data, error } = await auth.service
      .from('prospect_lists')
      .insert({ user_id: auth.user.id, workspace_id: workspaceId, name: normalizeListName(body.name as string), description: description || null })
      .select('id, name, description, updated_at')
      .maybeSingle()
    if (error) return listStoreError(error, 'The list could not be created.')
    if (!data) return NextResponse.json({ error: 'The list could not be created.' }, { status: 500 })
    return NextResponse.json({ list: { id: data.id, name: data.name, description: data.description, memberCount: 0, updatedAt: data.updated_at } }, { status: 201 })
  } catch (reason) {
    console.error('[lists] failed to create list', reason)
    return NextResponse.json({ error: 'The list could not be created.' }, { status: 500 })
  }
}
