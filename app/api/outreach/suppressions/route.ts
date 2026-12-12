import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { recordAuditEvent } from '@/lib/audit'
import {
  suppressionBelongsTo,
  validateSuppressionInput,
  type SuppressionRow,
} from '@/lib/suppressions'

/**
 * Do-not-contact list management (11 Dec 2026 live verify: the
 * outreach_suppressions table was live and honoured in enrol/send
 * checks, but no UI or API existed to see or manage it).
 *
 * Manual suppressions are workspace-scoped (security PR-C: no
 * cross-workspace poisoning); only unsubscribe/bounce/complaint
 * system records are global. A workspace
 * only ever lists/removes entries it created; other workspaces'
 * opt-outs stay invisible and unremovable here.
 *
 * workspace_id scoping needs migration 202612110010; until it is
 * applied the code falls back to created_by scoping, which is how
 * rows written before the migration are owned anyway.
 */

const BASE_COLUMNS = 'id, email, phone, domain, lead_id, reason, created_by, created_at'

function isMissingWorkspaceColumn(error: { message?: string } | null): boolean {
  return Boolean(error?.message && /workspace_id/.test(error.message))
}

async function listOwnSuppressions(
  service: any,
  userId: string,
  workspaceId: string,
): Promise<{ rows: SuppressionRow[]; scopedByWorkspace: boolean }> {
  const withWorkspace = await service
    .from('outreach_suppressions')
    .select(`${BASE_COLUMNS}, workspace_id`)
    .or(`workspace_id.eq.${workspaceId},created_by.eq.${userId}`)
    .order('created_at', { ascending: false })
    .limit(500)
  if (!withWorkspace.error) {
    return { rows: (withWorkspace.data ?? []) as SuppressionRow[], scopedByWorkspace: true }
  }
  if (!isMissingWorkspaceColumn(withWorkspace.error)) {
    throw new Error(withWorkspace.error.message)
  }
  const fallback = await service
    .from('outreach_suppressions')
    .select(BASE_COLUMNS)
    .eq('created_by', userId)
    .order('created_at', { ascending: false })
    .limit(500)
  if (fallback.error) throw new Error(fallback.error.message)
  return { rows: (fallback.data ?? []) as SuppressionRow[], scopedByWorkspace: false }
}

function present(row: SuppressionRow) {
  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    domain: row.domain,
    leadId: row.lead_id ?? null,
    reason: row.reason,
    createdAt: row.created_at ?? null,
  }
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  try {
    const { rows } = await listOwnSuppressions(auth.service, auth.user.id, workspaceId)
    return NextResponse.json({ suppressions: rows.map(present) })
  } catch (reason) {
    console.error('[suppressions] failed to list', reason)
    return NextResponse.json({ error: 'The do-not-contact list could not be loaded.' }, { status: 500 })
  }
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Suppression details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const validated = validateSuppressionInput({
    email: typeof body.email === 'string' ? body.email : null,
    phone: typeof body.phone === 'string' ? body.phone : null,
    domain: typeof body.domain === 'string' ? body.domain : null,
    reason: typeof body.reason === 'string' ? body.reason : null,
  })
  if ('error' in validated) return NextResponse.json({ error: validated.error }, { status: 400 })

  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const insert = {
      ...validated.value,
      created_by: auth.user.id,
      scope: 'workspace',
      source: 'manual',
    }
    let result = await auth.service
      .from('outreach_suppressions')
      .insert({ ...insert, workspace_id: workspaceId })
      .select(`${BASE_COLUMNS}, workspace_id`)
      .single()
    if (result.error && isMissingWorkspaceColumn(result.error)) {
      result = await auth.service
        .from('outreach_suppressions')
        .insert(insert)
        .select(BASE_COLUMNS)
        .single()
    }
    if (result.error) {
      // Unique email/domain: already suppressed somewhere. Say so
      // without revealing who recorded the opt-out.
      if (/duplicate|unique/i.test(result.error.message ?? '')) {
        return NextResponse.json(
          { error: 'That email or domain is already on this workspace do-not-contact list, so outreach to it is already blocked.' },
          { status: 409 },
        )
      }
      throw new Error(result.error.message)
    }
    await recordAuditEvent(auth.service, {
      actorId: auth.user.id,
      workspaceId,
      eventType: 'suppression_added',
      metadata: {
        suppressionId: result.data.id,
        email: validated.value.email,
        domain: validated.value.domain,
        hasPhone: Boolean(validated.value.phone),
        reason: validated.value.reason,
      },
    })
    return NextResponse.json({ suppression: present(result.data as SuppressionRow) }, { status: 201 })
  } catch (reason) {
    console.error('[suppressions] failed to add', reason)
    return NextResponse.json({ error: 'The entry could not be added to the do-not-contact list.' }, { status: 500 })
  }
}

export async function DELETE(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  const id = params.get('id')?.trim() ?? ''
  if (!workspaceId || !id) {
    return NextResponse.json({ error: 'Workspace id and entry id are required.' }, { status: 400 })
  }
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response

  try {
    const { rows } = await listOwnSuppressions(auth.service, auth.user.id, workspaceId)
    const row = rows.find((candidate) => candidate.id === id)
    if (!row || !suppressionBelongsTo(row, { userId: auth.user.id, workspaceId })) {
      return NextResponse.json(
        { error: 'That entry was not created by this workspace, so it cannot be removed here. Opt-outs recorded elsewhere stay in force.' },
        { status: 403 },
      )
    }
    const { data: deleted, error } = await auth.service
      .from('outreach_suppressions')
      .delete()
      .eq('id', id)
      .select('id')
    if (error) throw new Error(error.message)
    if (!deleted || deleted.length === 0) {
      return NextResponse.json(
        { error: 'That entry could not be removed because it is no longer owned by this workspace. Refresh the list and try again.' },
        { status: 409 },
      )
    }
    await recordAuditEvent(auth.service, {
      actorId: auth.user.id,
      workspaceId,
      eventType: 'suppression_removed',
      metadata: { suppressionId: id, email: row.email, domain: row.domain, hasPhone: Boolean(row.phone) },
    })
    return NextResponse.json({ removed: true })
  } catch (reason) {
    console.error('[suppressions] failed to remove', reason)
    return NextResponse.json({ error: 'The entry could not be removed.' }, { status: 500 })
  }
}
