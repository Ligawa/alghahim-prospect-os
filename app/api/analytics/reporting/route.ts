import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { withProbabilityFallback } from '@/lib/lead-outcomes'
import { summarizeReporting } from '@/lib/reporting'

/**
 * Reporting & analytics data — live, workspace-scoped rows only
 * (12 Dec 2026: the page previously mixed all-time dashboard counts
 * capped at 100 tasks / 50 drafts with a 7-day activity slice while
 * labelling everything with the selected 7/30/90-day range).
 *
 * Workspace scope: tables with workspace_id filter on it; user-owned
 * tables (saved_leads, lead_outcomes, outreach_drafts, email_events,
 * sequence_events) filter to the workspace's member user ids. Every
 * query pages through PostgREST's 1,000-row cap so counts tally.
 */

const PAGE = 1000
type QueryResult = { data: unknown[] | null; error: { code?: string; message?: string } | null }

async function fetchAll(query: () => any): Promise<any[]> {
  const rows: any[] = []
  for (let from = 0; ; from += PAGE) {
    const { data, error } = (await query().range(from, from + PAGE - 1)) as QueryResult
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < PAGE) break
  }
  return rows
}

/** Optional tables (bookings/chat/sequences): null = not set up, shown honestly. */
async function fetchOptional(query: () => any): Promise<any[] | null> {
  try {
    return await fetchAll(query)
  } catch (error) {
    const code = (error as { code?: string })?.code
    if (code === '42P01' || code === 'PGRST205') return null
    throw error
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const rawRange = Number(params.get('range') ?? '30')
  const range = [1, 7, 30, 90].includes(rawRange) ? rawRange : 30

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

    const savedQuery = (columns: string) => () =>
      service.from('saved_leads').select(columns).in('user_id', memberIds).order('id')
    const loadSaved = async () => {
      try {
        return await fetchAll(savedQuery('id, lead_id, created_at, archived_at'))
      } catch (error) {
        const code = (error as { code?: string })?.code
        if (code === '42703' || code === 'PGRST204') {
          return fetchAll(savedQuery('id, lead_id, created_at'))
        }
        throw error
      }
    }

    const [tasks, saved, outcomes, drafts, activity, emailEvents, bookings, sequences, sequenceEvents, chats] =
      await Promise.all([
        fetchAll(() => service.from('tasks')
          .select('lead_id, status, task_type, due_at, created_at, completed_at')
          .or(`workspace_id.eq.${workspaceId},assigned_to.in.${memberList},created_by.in.${memberList}`)
          .order('id')),
        loadSaved(),
        (async () => {
          const load = (columns: string) => async () => {
            try {
              return { data: await fetchAll(() => service.from('lead_outcomes').select(columns).in('user_id', memberIds).order('lead_id')), error: null }
            } catch (error) {
              return { data: null, error: error as { code?: string; message: string } }
            }
          }
          const result = await withProbabilityFallback({
            with: load('lead_id, stage, deal_value, probability, next_action, next_action_at'),
            without: load('lead_id, stage, deal_value, next_action, next_action_at'),
          })
          if (result.error) throw result.error
          return result.data ?? []
        })(),
        fetchAll(() => service.from('outreach_drafts')
          .select('status, created_at').in('user_id', memberIds).order('id')),
        fetchAll(() => service.from('activity_events')
          .select('event_type, created_at')
          .or(`workspace_id.eq.${workspaceId},user_id.in.${memberList}`)
          .order('created_at', { ascending: false })),
        fetchAll(() => service.from('email_events')
          .select('event_type, created_at').in('user_id', memberIds).order('created_at', { ascending: false })),
        fetchOptional(() => service.from('meeting_bookings')
          .select('status, created_at, meeting_date').eq('workspace_id', workspaceId).order('id')),
        fetchOptional(() => service.from('sequences')
          .select('status')
          .or(`workspace_id.eq.${workspaceId},user_id.in.${memberList}`)
          .order('id')),
        fetchOptional(() => service.from('sequence_events')
          .select('event_type, created_at').in('user_id', memberIds).order('created_at', { ascending: false })),
        fetchOptional(() => service.from('live_chat_conversations')
          .select('status, started_at').eq('workspace_id', workspaceId).order('id')),
      ])

    return NextResponse.json({
      report: summarizeReporting(
        { tasks, saved, outcomes: outcomes as any[], drafts, activity, emailEvents, bookings, sequences, sequenceEvents, chats },
        range,
      ),
    })
  } catch (reason) {
    console.error('[reporting] failed to load workspace reporting', reason)
    return NextResponse.json({ error: 'Reporting data could not be loaded from the database.' }, { status: 500 })
  }
}

export const dynamic = 'force-dynamic'
