import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { recordAuditEvent } from '@/lib/audit'
import { SAMPLE_PROSPECTS } from '@/lib/self-serve-onboarding'

/**
 * Optional sample/demo data for self-serve onboarding. Fictional
 * businesses, every name prefixed "SAMPLE —" and every email on
 * example.com, so demo rows can never be mistaken for real prospects
 * or emailed. Idempotent: loading twice changes nothing.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const workspaceId =
    body && typeof body === 'object' && typeof (body as Record<string, unknown>).workspaceId === 'string'
      ? ((body as Record<string, unknown>).workspaceId as string).trim()
      : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response
  const { service, user } = auth

  const rows = SAMPLE_PROSPECTS.map((sample, index) => ({
    user_id: user.id,
    place_id: `sample:onboarding-${index + 1}`,
    company: sample.company,
    industry: sample.industry,
    location: sample.location,
    emails: [sample.email],
    contact_links: [],
    status: 'new',
    notes: 'Sample demo prospect from onboarding. Fictional — safe to archive or delete.',
  }))
  const { data: saved, error } = await service
    .from('saved_leads')
    .upsert(rows, { onConflict: 'user_id,place_id' })
    .select('id, place_id')
  if (error) {
    console.error('[onboarding] sample data failed', error)
    return NextResponse.json({ error: 'Sample data could not be loaded.' }, { status: 500 })
  }

  // A clearly-labelled sample list holding them, created once.
  let listId: string | null = null
  const { data: existingList } = await service
    .from('prospect_lists')
    .select('id')
    .eq('user_id', user.id)
    .eq('name', 'SAMPLE — Getting started')
    .maybeSingle()
  if (existingList) {
    listId = existingList.id as string
  } else {
    const { data: created } = await service
      .from('prospect_lists')
      .insert({
        user_id: user.id,
        workspace_id: workspaceId,
        name: 'SAMPLE — Getting started',
        description: 'Demo list from onboarding with fictional sample prospects.',
      })
      .select('id')
      .single()
    listId = (created?.id as string | undefined) ?? null
  }
  if (listId && saved?.length) {
    await service
      .from('prospect_list_members')
      .upsert(
        saved.map((row) => ({ list_id: listId, lead_id: row.id })),
        { onConflict: 'list_id,lead_id', ignoreDuplicates: true },
      )
  }

  await recordAuditEvent(service, {
    actorId: user.id,
    workspaceId,
    eventType: 'onboarding_sample_data_loaded',
    metadata: { prospects: saved?.length ?? 0, listId },
  })
  return NextResponse.json({ ok: true, prospects: saved?.length ?? 0, listId })
}
