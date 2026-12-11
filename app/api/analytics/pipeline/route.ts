import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

/**
 * Pipeline analytics — live lead_outcomes + email_events for all
 * members of the requested workspace, paginated past PostgREST's
 * 1,000-row cap (12 Dec 2026: was signed-in-user-only and capped).
 * The Reporting page itself reads /api/analytics/reporting.
 */
async function fetchAll(query: () => any): Promise<any[]> {
  const rows: any[] = []
  for (let from = 0; ; from += 1000) {
    const { data, error } = await query().range(from, from + 999)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < 1000) break
  }
  return rows
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const { data: members, error: membersError } = await auth.service
      .from('workspace_members').select('user_id').eq('workspace_id', workspaceId)
    if (membersError) throw membersError
    const memberIds = (members ?? []).map((member: any) => member.user_id as string)
    if (!memberIds.includes(auth.user.id)) memberIds.push(auth.user.id)

    const [outcomes, events] = await Promise.all([
      fetchAll(() => auth.service.from('lead_outcomes')
        .select('stage, deal_value, lead_id, updated_at').in('user_id', memberIds).order('lead_id')),
      fetchAll(() => auth.service.from('email_events')
        .select('event_type, campaign_id, lead_id, created_at').in('user_id', memberIds)
        .order('created_at', { ascending: false })),
    ])

    const byStage = outcomes.reduce<Record<string, { count: number; value: number }>>((acc, row) => {
      const current = acc[row.stage] ?? { count: 0, value: 0 }
      current.count += 1
      current.value += Number(row.deal_value ?? 0)
      acc[row.stage] = current
      return acc
    }, {})
    const eventCounts = events.reduce<Record<string, number>>((acc, row) => {
      acc[row.event_type] = (acc[row.event_type] ?? 0) + 1
      return acc
    }, {})
    const pipelineValue = Object.values(byStage).reduce((sum, item) => sum + item.value, 0)
    return NextResponse.json({ byStage, eventCounts, pipelineValue, outcomes, events })
  } catch (reason) {
    console.error('[pipeline-analytics] failed', reason)
    return NextResponse.json({ error: 'Analytics unavailable.' }, { status: 500 })
  }
}

export const dynamic = 'force-dynamic'
