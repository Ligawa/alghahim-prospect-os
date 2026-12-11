import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getWorkspaceEntitlements, upgradeRequired } from '@/lib/entitlements'
import { emitWorkflowEvent } from '@/lib/workflows'
import { activityWarning, recordActivityEvent } from '@/lib/activity-events'

const TEAM_TASKS_MESSAGE = 'Assigning tasks to teammates is available on Growth and Professional.'

export async function GET() { const supabase = await createServerClient(); const { data: { user } } = await supabase.auth.getUser(); if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 }); const { data, error } = await supabase.from('tasks').select('id, title, description, status, priority, due_at, assigned_to, lead_id, workspace_id, task_type, started_at, completed_at, snoozed_until, outcome, metadata, created_at, updated_at').or(`assigned_to.eq.${user.id},created_by.eq.${user.id}`).order('due_at', { ascending: true }); if (error) return NextResponse.json({ error: error.message }, { status: 500 }); return NextResponse.json({ tasks: data ?? [] }) }

export async function PATCH(request: Request) { const supabase = await createServerClient(); const { data: { user } } = await supabase.auth.getUser(); if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 }); const body = await request.json(); if (!body.id) return NextResponse.json({ error: 'Task id is required.' }, { status: 400 }); if (body.assignedTo && !['admin', 'manager'].includes(String(user.app_metadata?.role ?? ''))) return NextResponse.json({ error: 'Only admins and managers can reassign tasks.' }, { status: 403 }); if (body.assignedTo && body.assignedTo !== user.id) { const { data: existingTask } = await supabase.from('tasks').select('workspace_id').eq('id', body.id).maybeSingle(); if (existingTask?.workspace_id && !(await getWorkspaceEntitlements(createServiceClient(), existingTask.workspace_id)).teamTasks) return upgradeRequired(TEAM_TASKS_MESSAGE) } const patch: Record<string, string | null> = {}; if (body.status) { const normalizedStatus = body.status === 'done' ? 'completed' : body.status; patch.status = normalizedStatus; if (normalizedStatus === 'in_progress') patch.started_at = new Date().toISOString(); if (normalizedStatus === 'completed') patch.completed_at = new Date().toISOString(); if (normalizedStatus !== 'completed') patch.completed_at = null; } if (body.assignedTo) patch.assigned_to = body.assignedTo; if (body.priority) patch.priority = body.priority; if (body.taskType) patch.task_type = body.taskType; if (body.dueAt !== undefined) patch.due_at = body.dueAt; if (body.snoozedUntil !== undefined) patch.snoozed_until = body.snoozedUntil; if (body.outcome !== undefined) patch.outcome = body.outcome; if (body.metadata !== undefined) patch.metadata = body.metadata; const { data, error } = await supabase.from('tasks').update(patch).eq('id', body.id).or(`assigned_to.eq.${user.id},created_by.eq.${user.id}`).select('id, title, description, status, priority, due_at, assigned_to, lead_id, workspace_id, task_type, started_at, completed_at, snoozed_until, outcome, metadata, created_at, updated_at').maybeSingle(); if (error) return NextResponse.json({ error: error.message }, { status: 500 }); if (!data) return NextResponse.json({ error: 'Task not found or you do not own it.' }, { status: 404 }); if (data.lead_id && body.status) await recordActivityEvent(createServiceClient(), { leadId: data.lead_id, eventType: body.status === 'completed' || body.status === 'done' ? 'task_completed' : 'task_updated', summary: `${data.title} marked ${body.status.replaceAll('_', ' ')}.`, actorId: user.id }); if ((body.status === 'completed' || body.status === 'done') && data.workspace_id) await emitWorkflowEvent(createServiceClient(), { trigger: 'task_completed', workspaceId: data.workspace_id, userId: user.id, leadId: data.lead_id, taskId: data.id }); return NextResponse.json({ task: data }) }

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to create follow-up tasks.' }, { status: 401 })
    const { title, description, priority = 'medium', taskType = 'follow_up', metadata = {} } = body
    const leadId = body.leadId || null
    const dueAt = body.dueAt || null
    const workspaceId = body.workspaceId || null
    const assignedTo = body.assignedTo || user.id
    if (!title) return NextResponse.json({ error: 'Task title is required.' }, { status: 400 })
    let membershipQuery = supabase.from('workspace_members').select('workspace_id, role').eq('user_id', user.id)
    if (workspaceId) membershipQuery = membershipQuery.eq('workspace_id', workspaceId)
    const { data: membership } = await membershipQuery.order('created_at', { ascending: true }).limit(1).maybeSingle()
    const workspaceRole = String(membership?.role ?? '')
    const role = String(user.app_metadata?.role ?? '')
    if (!['admin', 'manager', 'workspace_admin'].includes(role) && !['admin', 'manager', 'workspace_admin'].includes(workspaceRole)) return NextResponse.json({ error: 'Only workspace managers can create operational tasks.' }, { status: 403 })
    const resolvedWorkspaceId = workspaceId || membership?.workspace_id || null
    if (resolvedWorkspaceId && assignedTo && assignedTo !== user.id && !(await getWorkspaceEntitlements(createServiceClient(), resolvedWorkspaceId)).teamTasks) return upgradeRequired(TEAM_TASKS_MESSAGE)
    if (!resolvedWorkspaceId) return NextResponse.json({ error: 'Join a workspace before creating tasks.' }, { status: 403 })
    if (leadId) { const { data: saved } = await supabase.from('saved_leads').select('lead_id').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle(); if (!saved) return NextResponse.json({ error: 'Save this prospect before linking a task.' }, { status: 403 }); const { data: duplicate } = await supabase.from('tasks').select('id').eq('lead_id', leadId).eq('task_type', taskType).not('status', 'in', '(done,completed)').limit(1).maybeSingle(); if (duplicate) return NextResponse.json({ error: 'An open task of this type already exists for this prospect.' }, { status: 409 }) }
    const { data, error } = await supabase.from('tasks').insert({ lead_id: leadId, title, description: description || null, due_at: dueAt || null, priority, status: 'todo', task_type: taskType, workspace_id: resolvedWorkspaceId, metadata, created_by: user.id, assigned_to: assignedTo || user.id }).select('id, title, description, status, priority, due_at, lead_id, workspace_id, task_type, metadata').single()
    if (error) throw error
    let activity: Awaited<ReturnType<typeof recordActivityEvent>> | undefined
    if (leadId) {
      // Service client: user-client activity writes can fail silently
      // under RLS (see lib/activity-events.ts); the helper logs failures.
      activity = await recordActivityEvent(createServiceClient(), {
        leadId,
        workspaceId: resolvedWorkspaceId,
        eventType: 'task_created',
        summary: `Created task: ${title}`,
        actorId: user.id,
        details: { due_at: dueAt ?? null, task_type: taskType },
      })
    }
    return NextResponse.json({ task: data, activityWarning: activity ? activityWarning(activity) : undefined })
  } catch (error) {
    console.error('[v0] follow-up task failed', error)
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to create this follow-up task.' }, { status: 500 })
  }
}
