import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'
import { loadSavedProspects } from '@/lib/saved-prospects'
import {
  HygieneError,
  findDuplicatePairs,
  mergeProspects,
  restoreProspect,
  staleFlag,
  type HygieneProspect,
} from '@/lib/data-hygiene'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function authorize(workspaceId: string) {
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return { response: auth.response } as const
  const moduleError = await crmWorkspaceError(auth.service, workspaceId)
  if (moduleError) return { response: moduleError } as const
  return { auth } as const
}

function present(prospect: HygieneProspect & { contactUpdatedAt?: string | null }) {
  return {
    id: prospect.id,
    leadId: prospect.lead_id,
    company: prospect.company ?? null,
    industry: prospect.industry ?? null,
    location: prospect.location ?? null,
    website: prospect.website ?? null,
    phone: prospect.phone ?? null,
    emails: prospect.emails ?? [],
    contactName: prospect.contactName ?? null,
    contactEmail: prospect.contactEmail ?? null,
    source: prospect.source ?? null,
    stage: prospect.stage ?? null,
    createdAt: prospect.created_at ?? null,
    updatedAt: prospect.updated_at ?? null,
    archivedAt: prospect.archived_at ?? null,
    archivedReason: prospect.archived_reason ?? null,
    mergedIntoLeadId: prospect.merged_into_lead_id ?? null,
  }
}

/**
 * Possible duplicates, stale flags and archived records over saved
 * prospects only (§3.7). The 51,888-business dataset is not touched.
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { auth } = authorized

  try {
    const [{ rows: saved, archiveColumnsPresent }, contactsResult, outcomesResult] = await Promise.all([
      loadSavedProspects(auth.service, auth.user.id),
      // contact_enrichment.lead_id is the saved_leads row id (PR #40).
      auth.service.from('contact_enrichment')
        .select('lead_id, contact_name, email, phone, source, updated_at')
        .eq('user_id', auth.user.id)
        .limit(2000),
      auth.service.from('lead_outcomes').select('lead_id, stage').eq('user_id', auth.user.id),
    ])
    if (contactsResult.error) throw contactsResult.error
    if (outcomesResult.error) throw outcomesResult.error

    const contactBySavedId = new Map(((contactsResult.data ?? []) as {
      lead_id: string; contact_name: string | null; email: string | null; phone: string | null; source: string | null; updated_at: string | null
    }[]).map((contact) => [contact.lead_id, contact]))
    const stageByLead = new Map(((outcomesResult.data ?? []) as { lead_id: string; stage: string }[])
      .map((outcome) => [outcome.lead_id, outcome.stage]))

    const prospects = saved.map((row) => {
      const contact = contactBySavedId.get(row.id)
      return {
        ...row,
        contactName: contact?.contact_name ?? null,
        contactEmail: contact?.email ?? null,
        contactPhone: contact?.phone ?? null,
        source: contact?.source ?? null,
        contactUpdatedAt: contact?.updated_at ?? null,
        stage: stageByLead.get(row.lead_id) ?? 'new',
      }
    })

    const now = new Date()
    const pairs = findDuplicatePairs(prospects).map((pair) => ({
      reasons: pair.reasons,
      a: present(pair.a),
      b: present(pair.b),
    }))
    const stale = prospects
      .filter((prospect) => !prospect.archived_at)
      .map((prospect) => ({ prospect: present(prospect), flag: staleFlag(prospect, now) }))
      .filter((entry) => entry.flag.needsReview)
      .map((entry) => ({ ...entry.prospect, reasons: entry.flag.reasons }))
    const archived = prospects.filter((prospect) => prospect.archived_at).map(present)

    return NextResponse.json({
      pairs,
      stale,
      archived,
      counts: { saved: prospects.filter((prospect) => !prospect.archived_at).length, pairs: pairs.length, stale: stale.length, archived: archived.length },
      archiveColumnsPresent,
      note: archiveColumnsPresent
        ? undefined
        : 'Merging needs the Phase 3 migration (202612110002) applied first, so merged-away records can be archived instead of deleted.',
    })
  } catch (reason) {
    console.error('[data-hygiene] failed to load', reason)
    return NextResponse.json({ error: 'Data hygiene could not be loaded.' }, { status: 500 })
  }
}

/** Manual merge or restore. Nothing here auto-merges or deletes. */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Merge details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { auth } = authorized

  try {
    if (body.action === 'merge') {
      const keeperLeadId = typeof body.keeperLeadId === 'string' ? body.keeperLeadId.trim() : ''
      const otherLeadId = typeof body.otherLeadId === 'string' ? body.otherLeadId.trim() : ''
      const summary = await mergeProspects(auth.service, { userId: auth.user.id, workspaceId, keeperLeadId, otherLeadId })
      return NextResponse.json({ merged: true, summary })
    }
    if (body.action === 'restore') {
      const leadId = typeof body.leadId === 'string' ? body.leadId.trim() : ''
      if (!leadId) return NextResponse.json({ error: 'Lead id is required.' }, { status: 400 })
      await restoreProspect(auth.service, { userId: auth.user.id, leadId })
      return NextResponse.json({ restored: true })
    }
    return NextResponse.json({ error: 'Choose merge or restore.' }, { status: 400 })
  } catch (reason) {
    if (reason instanceof HygieneError) {
      return NextResponse.json({ error: reason.message }, { status: reason.status })
    }
    console.error('[data-hygiene] action failed', reason)
    return NextResponse.json({ error: 'The action could not be completed. Nothing was deleted.' }, { status: 500 })
  }
}
