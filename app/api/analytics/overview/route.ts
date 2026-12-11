import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { withProbabilityFallback } from '@/lib/lead-outcomes'
import { loadSavedProspects } from '@/lib/saved-prospects'
import { buildOverview } from '@/lib/overview-dashboard'

/**
 * Overview dashboard data (Phase 3 §3.6). One fixed view whose numbers
 * are built from the same helpers and population as the board,
 * Reports and the Phase 2 forecast (lib/overview-dashboard.ts) — if
 * they ever disagree, this dashboard is the one that is wrong.
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const [{ rows: saved }, outcomesResult, tasksResult, eventsResult, contactsResult, archivedResult] = await Promise.all([
      loadSavedProspects(auth.service, auth.user.id),
      withProbabilityFallback({
        with: () => auth.service.from('lead_outcomes').select('lead_id, stage, deal_value, probability, next_action, next_action_at').eq('user_id', auth.user.id),
        without: () => auth.service.from('lead_outcomes').select('lead_id, stage, deal_value, next_action, next_action_at').eq('user_id', auth.user.id),
      }),
      auth.service.from('tasks').select('id, lead_id, status, due_at')
        .or(`assigned_to.eq.${auth.user.id},created_by.eq.${auth.user.id},workspace_id.eq.${workspaceId}`)
        .not('status', 'in', '(done,completed)'),
      auth.service.from('email_events').select('event_type, created_at').eq('user_id', auth.user.id),
      // contact_enrichment.lead_id is the saved_leads row id (PR #40).
      auth.service.from('contact_enrichment').select('lead_id, contact_name, email').eq('user_id', auth.user.id).limit(2000),
      auth.service.from('triage_archive').select('lead_id').eq('user_id', auth.user.id),
    ])
    for (const [label, result] of [['lead_outcomes', outcomesResult], ['tasks', tasksResult], ['email_events', eventsResult], ['contact_enrichment', contactsResult], ['triage_archive', archivedResult]] as const) {
      if (result.error) {
        console.error(`[overview] query failed: ${label}`, result.error)
        throw result.error
      }
    }

    const overview = buildOverview({
      saved,
      outcomes: (outcomesResult.data ?? []) as never[],
      tasks: (tasksResult.data ?? []) as never[],
      outreachEvents: (eventsResult.data ?? []) as never[],
      contacts: (contactsResult.data ?? []) as never[],
      triageArchivedLeadIds: ((archivedResult.data ?? []) as { lead_id: string }[]).map((row) => row.lead_id),
    })
    return NextResponse.json({ overview })
  } catch (reason) {
    console.error('[overview] failed to load dashboard', reason)
    return NextResponse.json({ error: 'The overview dashboard could not be loaded.' }, { status: 500 })
  }
}

export const dynamic = 'force-dynamic'
