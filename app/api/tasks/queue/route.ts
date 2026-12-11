import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { scoreProspect, type LeadScore, type LeadScoreBreakdown, type LeadScoreFacts } from '@/lib/lead-score'

type TaskRow = {
  id: string
  lead_id: string | null
  title: string
  status: string
  priority: string
  due_at: string | null
  task_type: string | null
  created_at: string
}

type SavedLeadRow = {
  id: string
  lead_id: string
  company?: string | null
  website?: string | null
  phone?: string | null
  emails?: string[] | null
}

function isOverdue(task: Pick<TaskRow, 'due_at' | 'status'>): boolean {
  if (!task.due_at || ['done', 'completed'].includes(task.status)) return false
  const due = new Date(task.due_at)
  return !Number.isNaN(due.getTime()) && due < new Date()
}

const NAIROBI_DAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi', year: 'numeric', month: '2-digit', day: '2-digit' })

export function isDueToday(task: Pick<TaskRow, 'due_at' | 'status'>, now = new Date()): boolean {
  if (!task.due_at || ['done', 'completed'].includes(task.status)) return false
  const due = new Date(task.due_at)
  if (Number.isNaN(due.getTime())) return false
  // Due-today in Africa/Nairobi, not server-local time (UTC on Vercel):
  // a task due this morning EAT must not read as yesterday/tomorrow.
  return NAIROBI_DAY.format(due) === NAIROBI_DAY.format(now)
}

export type QueueItem =
  | { kind: 'task'; task: TaskRow; reason: 'overdue' | 'due_today' | 'upcoming'; score: number | null; breakdown: LeadScoreBreakdown | null }
  | { kind: 'prospect'; leadId: string; company: string | null; reason: 'no_next_step'; score: number | null; breakdown: LeadScoreBreakdown | null }

/**
 * "Up next" task queue (plan §3.3): overdue tasks first, then tasks due
 * today, then prospects with no next step. Each row shows the prospect, the
 * task, its due date and one action. With ?sort=score the queue is ordered
 * by lead score instead. Completing a task from the queue asks for the next
 * step (the UI collects it); the queue itself never completes silently.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const sort = params.get('sort') === 'score' ? 'score' : 'due'

  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const [tasksResult, savedLeadsResult, outcomesResult, contactsResult, eventsResult] = await Promise.all([
      auth.service
        .from('tasks')
        .select('id, lead_id, title, status, priority, due_at, task_type, created_at')
        .or(`assigned_to.eq.${auth.user.id},created_by.eq.${auth.user.id},workspace_id.eq.${workspaceId}`)
        .not('status', 'in', '(done,completed)')
        .order('due_at', { ascending: true })
        .limit(100),
      auth.service.from('saved_leads').select('id, lead_id, company, website, phone, emails').eq('user_id', auth.user.id).limit(500),
      auth.service.from('lead_outcomes').select('lead_id, next_action, next_action_at').eq('user_id', auth.user.id),
      auth.service.from('contact_enrichment').select('lead_id, contact_name, email, phone').eq('user_id', auth.user.id),
      auth.service.from('sequence_events').select('lead_id, event_type').in('event_type', ['opened', 'clicked', 'replied']).eq('user_id', auth.user.id).limit(1000),
    ])
    // Never swallow query errors: silently returning an empty queue hid
    // sequence-created tasks live (11 Dec 2026). Fail loudly instead.
    for (const [label, result] of [['tasks', tasksResult], ['saved_leads', savedLeadsResult], ['lead_outcomes', outcomesResult], ['contact_enrichment', contactsResult], ['sequence_events', eventsResult]] as const) {
      if (result.error) {
        console.error(`[tasks] queue query failed: ${label}`, result.error)
        throw result.error
      }
    }
    const tasks = tasksResult.data
    const savedLeads = savedLeadsResult.data
    const outcomes = outcomesResult.data
    const contacts = contactsResult.data
    const events = eventsResult.data
    const taskRows = (tasks ?? []) as TaskRow[]
    const leads = (savedLeads ?? []) as SavedLeadRow[]
    const outcomeByLead = new Map(((outcomes ?? []) as { lead_id: string; next_action: string | null; next_action_at: string | null }[]).map((row) => [row.lead_id, row]))
    const contactByLead = new Map(((contacts ?? []) as { lead_id: string; contact_name: string | null; email: string | null; phone: string | null }[]).map((row) => [row.lead_id, row]))
    const engaged = new Map<string, Set<string>>()
    for (const event of (events ?? []) as { lead_id: string; event_type: string }[]) {
      if (!engaged.has(event.lead_id)) engaged.set(event.lead_id, new Set())
      engaged.get(event.lead_id)?.add(event.event_type)
    }

    // The breakdown travels with the score so the queue can show why a
    // prospect scored what it did, instead of a bare number.
    const scores = new Map<string, LeadScore>()
    for (const lead of leads) {
      // contact_enrichment.lead_id is the saved_leads row id; scores stay
      // keyed by leads.id below for task/outcome matching.
      const contact = contactByLead.get(lead.id)
      const seen = engaged.get(lead.lead_id) ?? new Set<string>()
      const facts: LeadScoreFacts = {
        hasEmail: Boolean((lead.emails ?? []).length || contact?.email),
        hasWebsite: Boolean(lead.website),
        hasNamedContact: Boolean(contact?.contact_name?.trim()),
        hasPhone: Boolean(lead.phone || contact?.phone),
        openedSequenceEmail: seen.has('opened'),
        clickedSequenceEmail: seen.has('clicked'),
        repliedToSequenceEmail: seen.has('replied'),
      }
      scores.set(lead.lead_id, scoreProspect(facts))
    }

    const scoreOf = (leadId: string | null): { score: number | null; breakdown: LeadScoreBreakdown | null } => {
      if (!leadId) return { score: null, breakdown: null }
      const found = scores.get(leadId)
      return found ? { score: found.score, breakdown: found.breakdown } : { score: null, breakdown: null }
    }

    const items: QueueItem[] = []
    for (const task of taskRows) {
      if (isOverdue(task)) items.push({ kind: 'task', task, reason: 'overdue', ...scoreOf(task.lead_id) })
    }
    for (const task of taskRows) {
      if (!isOverdue(task) && isDueToday(task)) items.push({ kind: 'task', task, reason: 'due_today', ...scoreOf(task.lead_id) })
    }
    // Upcoming open tasks too (11 Dec 2026: a workflow task due in
    // 2 days was created but invisible here, so the rule looked broken).
    for (const task of taskRows) {
      if (!isOverdue(task) && !isDueToday(task)) items.push({ kind: 'task', task, reason: 'upcoming', ...scoreOf(task.lead_id) })
    }
    const archived = await auth.service.from('triage_archive').select('lead_id').eq('user_id', auth.user.id)
    if (archived.error) {
      console.error('[tasks] queue query failed: triage_archive', archived.error)
      throw archived.error
    }
    const archivedIds = new Set(((archived.data ?? []) as { lead_id: string }[]).map((row) => row.lead_id))
    for (const lead of leads) {
      const outcome = outcomeByLead.get(lead.lead_id)
      const hasNextStep = Boolean(outcome?.next_action?.trim() || outcome?.next_action_at)
      if (!hasNextStep && !archivedIds.has(lead.lead_id)) {
        items.push({ kind: 'prospect', leadId: lead.lead_id, company: lead.company ?? null, reason: 'no_next_step', ...scoreOf(lead.lead_id) })
      }
    }

    const ordered = sort === 'score' ? [...items].sort((a, b) => (b.score ?? 0) - (a.score ?? 0)) : items
    return NextResponse.json({ queue: ordered, sort })
  } catch (reason) {
    console.error('[tasks] failed to load queue', reason)
    return NextResponse.json({ error: 'The task queue could not be loaded.' }, { status: 500 })
  }
}
