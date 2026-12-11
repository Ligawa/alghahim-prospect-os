import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { fetchOwnedList, listNotFound, listStoreError } from '@/lib/lists'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function findSavedLead(service: SupabaseClient, userId: string, leadId: string) {
  const byLeadId = await service
    .from('saved_leads')
    .select('lead_id')
    .eq('user_id', userId)
    .eq('lead_id', leadId)
    .maybeSingle()
  if (byLeadId.error) throw byLeadId.error
  if (byLeadId.data) return byLeadId.data

  const byPlaceId = await service
    .from('saved_leads')
    .select('lead_id')
    .eq('user_id', userId)
    .eq('place_id', leadId)
    .maybeSingle()
  if (byPlaceId.error) throw byPlaceId.error
  return byPlaceId.data
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid list id is required.' }, { status: 400 })

  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Prospect details are required.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (!leadId || leadId.length > 256) return NextResponse.json({ error: 'A valid prospect id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const list = await fetchOwnedList(auth.service, auth.user.id, id)
    if (!list) return listNotFound('list')

    // Only a prospect the user has saved can be added to a list.
    const saved = await findSavedLead(auth.service, auth.user.id, leadId)
    if (!saved) return NextResponse.json({ error: 'This prospect is not saved in your CRM.' }, { status: 404 })

    // Adding a prospect that is already on the list is a no-op success.
    const { data: existing, error: existingError } = await auth.service
      .from('prospect_list_members')
      .select('lead_id')
      .eq('list_id', id)
      .eq('lead_id', leadId)
      .maybeSingle()
    if (existingError) return listStoreError(existingError, 'The prospect could not be added to the list.')
    if (existing) return NextResponse.json({ added: false, alreadyMember: true })

    const { error } = await auth.service
      .from('prospect_list_members')
      .insert({ list_id: id, lead_id: leadId })
    if (error) {
      // A concurrent add of the same prospect is the same no-op success.
      if (error.code === '23505') return NextResponse.json({ added: false, alreadyMember: true })
      return listStoreError(error, 'The prospect could not be added to the list.')
    }
    return NextResponse.json({ added: true }, { status: 201 })
  } catch (reason) {
    console.error('[lists] failed to add list member', reason)
    return NextResponse.json({ error: 'The prospect could not be added to the list.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid list id is required.' }, { status: 400 })

  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Prospect details are required.' }, { status: 400 })

  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (!leadId) return NextResponse.json({ error: 'A valid prospect id is required.' }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const list = await fetchOwnedList(auth.service, auth.user.id, id)
    if (!list) return listNotFound('list')

    const { error } = await auth.service
      .from('prospect_list_members')
      .delete()
      .eq('list_id', id)
      .eq('lead_id', leadId)
    if (error) return listStoreError(error, 'The prospect could not be removed from the list.')
    return NextResponse.json({ removed: true })
  } catch (reason) {
    console.error('[lists] failed to remove list member', reason)
    return NextResponse.json({ error: 'The prospect could not be removed from the list.' }, { status: 500 })
  }
}
