import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { withProbabilityFallback } from '@/lib/lead-outcomes'
import { loadSavedProspects } from '@/lib/saved-prospects'
import { buildOverview, type DatasetCoverage } from '@/lib/overview-dashboard'
import { datasetCountsNeon } from '@/lib/dataset-db'

/**
 * Overview dashboard data (Phase 3 §3.6). One fixed view whose numbers
 * are built from the same helpers and population as the board,
 * Reports and the Phase 2 forecast (lib/overview-dashboard.ts) — if
 * they ever disagree, this dashboard is the one that is wrong.
 *
 * 12 Dec 2026 real-data fix: dataset coverage is counted live from
 * imported_businesses (was a hardcoded 51,888 constant), and every
 * workspace figure covers all workspace members (was only the
 * signed-in user) with pagination past PostgREST's 1,000-row cap.
 */

const PAGE = 1000
async function fetchAll(query: () => any): Promise<any[]> {
  const rows: any[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await query().range(from, from + PAGE - 1)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

async function liveDatasetCoverage(service: any): Promise<DatasetCoverage | null> {
  const count = async (filter?: (q: any) => any) => {
    const base = service.from('imported_businesses').select('id', { count: 'exact', head: true })
    const { count: total, error } = await (filter ? filter(base) : base)
    if (error || typeof total !== 'number') throw error ?? new Error('count unavailable')
    return total
  }
  try {
    const neonCounts = await datasetCountsNeon().catch(() => null)
    if (neonCounts) {
      const percent = (value: number) => (neonCounts.total ? Math.round((value / neonCounts.total) * 1000) / 10 : 0)
      return { businesses: neonCounts.total, emailPercent: percent(neonCounts.withEmail), namedContactPercent: percent(neonCounts.withContact) }
    }
    const [businesses, withEmail, withContact] = await Promise.all([
      count(),
      count((q) => q.not('email', 'is', null).neq('email', '')),
      count((q) => q.not('contact_person', 'is', null).neq('contact_person', '')),
    ])
    const percent = (value: number) => (businesses ? Math.round((value / businesses) * 1000) / 10 : 0)
    return { businesses, emailPercent: percent(withEmail), namedContactPercent: percent(withContact) }
  } catch (reason) {
    console.error('[overview] live dataset coverage count failed', reason)
    return null
  }
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  const service = auth.service

  try {
    const { data: members, error: membersError } = await service
      .from('workspace_members').select('user_id').eq('workspace_id', workspaceId)
    if (membersError) throw membersError
    const memberIds = (members ?? []).map((member: any) => member.user_id as string)
    if (!memberIds.includes(auth.user.id)) memberIds.push(auth.user.id)
    const memberList = `(${memberIds.join(',')})`

    const loadOutcomes = (columns: string) => async () => {
      try {
        return { data: await fetchAll(() => service.from('lead_outcomes').select(columns).in('user_id', memberIds).order('lead_id')), error: null }
      } catch (error) {
        return { data: null, error: error as { code?: string; message: string } }
      }
    }

    const [{ rows: saved }, outcomesResult, tasks, outreachEvents, contacts, archived, datasetCoverage] =
      await Promise.all([
        loadSavedProspects(service, memberIds),
        withProbabilityFallback({
          with: loadOutcomes('lead_id, stage, deal_value, probability, next_action, next_action_at'),
          without: loadOutcomes('lead_id, stage, deal_value, next_action, next_action_at'),
        }),
        fetchAll(() => service.from('tasks').select('id, lead_id, status, due_at')
          .or(`workspace_id.eq.${workspaceId},assigned_to.in.${memberList},created_by.in.${memberList}`)
          .not('status', 'in', '(done,completed)').order('id')),
        fetchAll(() => service.from('email_events').select('event_type, created_at')
          .in('user_id', memberIds).order('created_at', { ascending: false })),
        fetchAll(() => service.from('contact_enrichment').select('lead_id, contact_name, email')
          .in('user_id', memberIds).order('lead_id')),
        fetchAll(() => service.from('triage_archive').select('lead_id').in('user_id', memberIds).order('lead_id')),
        liveDatasetCoverage(service),
      ])
    if (outcomesResult.error) throw outcomesResult.error

    const overview = buildOverview({
      saved,
      outcomes: (outcomesResult.data ?? []) as never[],
      tasks: tasks as never[],
      outreachEvents: outreachEvents as never[],
      contacts: contacts as never[],
      triageArchivedLeadIds: archived.map((row: any) => row.lead_id as string),
      datasetCoverage,
    })
    return NextResponse.json({ overview })
  } catch (reason) {
    console.error('[overview] failed to load dashboard', reason)
    return NextResponse.json({ error: 'The overview dashboard could not be loaded.' }, { status: 500 })
  }
}

export const dynamic = 'force-dynamic'
