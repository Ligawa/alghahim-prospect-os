import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'

/**
 * Triage — "Needs attention" (plan §3.4). Two lists, no new tables except
 * the archive: prospects with no next step, and overdue tasks. Each row
 * offers: assign a next step (via /api/pipeline), enrol in a sequence (via
 * /api/sequences/[id]/enroll), set a task (via /api/tasks), or archive from
 * triage (records a reason and a date, and never deletes the prospect).
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response

  try {
    const [{ data: savedLeads }, { data: outcomes }, { data: tasks }, { data: archived }] = await Promise.all([
      auth.service.from('saved_leads').select('lead_id, company, industry, location').eq('user_id', auth.user.id).limit(500),
      auth.service.from('lead_outcomes').select('lead_id, next_action, next_action_at').eq('user_id', auth.user.id),
      auth.service
        .from('tasks')
        .select('id, lead_id, title, status, priority, due_at, task_type, created_at')
        .or(`assigned_to.eq.${auth.user.id},created_by.eq.${auth.user.id}`)
        .not('status', 'in', '(done,completed)')
        .order('due_at', { ascending: true })
        .limit(100),
      auth.service.from('triage_archive').select('lead_id, reason, archived_at').eq('user_id', auth.user.id),
    ])

    const archivedByLead = new Map(((archived ?? []) as { lead_id: string; reason: string; archived_at: string }[]).map((row) => [row.lead_id, row]))
    const outcomeByLead = new Map(((outcomes ?? []) as { lead_id: string; next_action: string | null; next_action_at: string | null }[]).map((row) => [row.lead_id, row]))
    const now = new Date()
    const noNextStep = ((savedLeads ?? []) as { lead_id: string; company?: string | null; industry?: string | null; location?: string | null }[])
      .filter((lead) => {
        const outcome = outcomeByLead.get(lead.lead_id)
        const hasNextStep = Boolean(outcome?.next_action?.trim() || outcome?.next_action_at)
        return !hasNextStep && !archivedByLead.has(lead.lead_id)
      })
      .map((lead) => ({ leadId: lead.lead_id, company: lead.company ?? null, industry: lead.industry ?? null, location: lead.location ?? null }))
    const overdueTasks = ((tasks ?? []) as { id: string; lead_id: string | null; title: string; status: string; priority: string; due_at: string | null; task_type: string | null; created_at: string }[])
      .filter((task) => {
        if (!task.due_at) return false
        const due = new Date(task.due_at)
        return !Number.isNaN(due.getTime()) && due < now
      })

    return NextResponse.json({
      noNextStep,
      overdueTasks,
      counts: { noNextStep: noNextStep.length, overdueTasks: overdueTasks.length, archived: archivedByLead.size },
    })
  } catch (reason) {
    console.error('[triage] failed to load triage', reason)
    return NextResponse.json({ error: 'Triage could not be loaded.' }, { status: 500 })
  }
}
