import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { fetchOwnedList, listNotFound, listStoreError, normalizeListName, validateListName } from '@/lib/lists'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function authorize(request: Request, body?: Record<string, unknown>) {
  const workspaceId =
    body && typeof body.workspaceId === 'string'
      ? body.workspaceId.trim()
      : new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return { response: NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 }) }
  const auth = await authorizeWorkspace(workspaceId)
  return auth
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid list id is required.' }, { status: 400 })

  const auth = await authorize(request)
  if ('response' in auth) return auth.response

  try {
    const list = await fetchOwnedList(auth.service, auth.user.id, id)
    if (!list) return listNotFound('list')

    const { data: members, error: membersError } = await auth.service
      .from('prospect_list_members')
      .select('lead_id, added_at')
      .eq('list_id', id)
      .order('added_at', { ascending: false })
    if (membersError) return listStoreError(membersError, 'List members could not be loaded.')

    const leadIds = (members ?? []).map((member) => member.lead_id as string)
    const byLeadId = new Map<string, Record<string, unknown>>()
    const contactByLeadId = new Map<string, string>()
    if (leadIds.length) {
      const { data: saved, error: savedError } = await auth.service
        .from('saved_leads')
        .select('id, lead_id, company, industry, location, website, phone, emails')
        .eq('user_id', auth.user.id)
        .in('lead_id', leadIds)
      if (savedError) return listStoreError(savedError, 'List members could not be loaded.')
      for (const row of saved ?? []) byLeadId.set(row.lead_id as string, row as Record<string, unknown>)

      // List members key by leads.id, but contact_enrichment.lead_id is
      // the saved_leads row id — translate through the saved rows first,
      // then map each contact name back to its member's lead id.
      const savedRowIdToLeadId = new Map<string, string>()
      for (const row of saved ?? []) {
        if (typeof row.id === 'string') savedRowIdToLeadId.set(row.id, row.lead_id as string)
      }
      const savedRowIds = [...savedRowIdToLeadId.keys()]
      if (savedRowIds.length) {
        const { data: contacts } = await auth.service
          .from('contact_enrichment')
          .select('lead_id, contact_name')
          .eq('user_id', auth.user.id)
          .in('lead_id', savedRowIds)
        for (const row of contacts ?? []) {
          const memberLeadId = savedRowIdToLeadId.get(row.lead_id as string)
          if (memberLeadId && typeof row.contact_name === 'string' && row.contact_name.trim()) {
            contactByLeadId.set(memberLeadId, row.contact_name.trim())
          }
        }
      }
    }

    return NextResponse.json({
      list: { id: list.id, name: list.name, description: list.description, updatedAt: list.updated_at },
      members: (members ?? []).map((member) => {
        const saved = byLeadId.get(member.lead_id as string)
        return {
          leadId: member.lead_id,
          company: (saved?.company as string | null) ?? null,
          industry: (saved?.industry as string | null) ?? null,
          location: (saved?.location as string | null) ?? null,
          website: (saved?.website as string | null) ?? null,
          phone: (saved?.phone as string | null) ?? null,
          emails: (saved?.emails as string[] | null) ?? null,
          contactName: contactByLeadId.get(member.lead_id as string) ?? null,
          addedAt: member.added_at,
        }
      }),
    })
  } catch (reason) {
    console.error('[lists] failed to load list', reason)
    return NextResponse.json({ error: 'The list could not be loaded.' }, { status: 500 })
  }
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid list id is required.' }, { status: 400 })

  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'List details are required.' }, { status: 400 })

  if (body.name !== undefined) {
    const nameError = validateListName(body.name)
    if (nameError) return NextResponse.json({ error: nameError }, { status: 400 })
  }
  const description = typeof body.description === 'string' ? body.description.trim().slice(0, 500) : undefined

  const auth = await authorize(request, body)
  if ('response' in auth) return auth.response

  try {
    const list = await fetchOwnedList(auth.service, auth.user.id, id)
    if (!list) return listNotFound('list')

    const updates: Record<string, unknown> = { updated_at: new Date().toISOString() }
    if (body.name !== undefined) updates.name = normalizeListName(body.name as string)
    if (description !== undefined) updates.description = description || null

    const { data, error } = await auth.service
      .from('prospect_lists')
      .update(updates)
      .eq('id', id)
      .select('id, name, description, updated_at')
      .maybeSingle()
    if (error) return listStoreError(error, 'The list could not be updated.')
    if (!data) return NextResponse.json({ error: 'The list could not be updated.' }, { status: 500 })
    return NextResponse.json({ list: { id: data.id, name: data.name, description: data.description, updatedAt: data.updated_at } })
  } catch (reason) {
    console.error('[lists] failed to update list', reason)
    return NextResponse.json({ error: 'The list could not be updated.' }, { status: 500 })
  }
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!id.trim()) return NextResponse.json({ error: 'A valid list id is required.' }, { status: 400 })

  const auth = await authorize(request)
  if ('response' in auth) return auth.response

  try {
    const list = await fetchOwnedList(auth.service, auth.user.id, id)
    if (!list) return listNotFound('list')

    // Deleting a list removes only its membership rows — never the
    // prospects themselves.
    const { error: membersError } = await auth.service.from('prospect_list_members').delete().eq('list_id', id)
    if (membersError) return listStoreError(membersError, 'The list could not be deleted.')
    const { error } = await auth.service.from('prospect_lists').delete().eq('id', id)
    if (error) return listStoreError(error, 'The list could not be deleted.')
    return NextResponse.json({ deleted: true })
  } catch (reason) {
    console.error('[lists] failed to delete list', reason)
    return NextResponse.json({ error: 'The list could not be deleted.' }, { status: 500 })
  }
}
