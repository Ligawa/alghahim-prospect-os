import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'

const ADMIN_ROLES = new Set(['workspace_admin', 'workspace_owner', 'admin', 'owner', 'manager'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function setupError(error: { code?: string }) {
  const missingSchema = error.code === '42P01' || error.code === 'PGRST205'
  return NextResponse.json({
    error: missingSchema
      ? 'CRM automations are not set up. Apply the latest CRM migrations, then reload.'
      : 'CRM automations could not be saved. Please try again.',
  }, { status: missingSchema ? 503 : 500 })
}

async function authorizeAutomationWorkspace(workspaceId: string) {
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return { response: auth.response } as const
  const moduleError = await crmWorkspaceError(auth.service, workspaceId)
  if (moduleError) return { response: moduleError } as const
  if (!ADMIN_ROLES.has(auth.role)) {
    return { response: NextResponse.json({ error: 'Only workspace managers and admins can manage automations.' }, { status: 403 }) } as const
  }
  return { auth } as const
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorizeAutomationWorkspace(workspaceId)
  if ('response' in authorized) return authorized.response

  const { data, error } = await authorized.auth.service
    .from('crm_automation_rules')
    .select('id, name, trigger_event, action_type, config, enabled, created_at, updated_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
  if (error) return setupError(error)
  return NextResponse.json({ rules: data ?? [] })
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Automation details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const name = typeof body.name === 'string' ? body.name.trim() : ''
  const taskTitle = typeof body.taskTitle === 'string' ? body.taskTitle.trim() : ''
  const dueInDays = Number(body.dueInDays)
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  if (name.length < 1 || name.length > 100) return NextResponse.json({ error: 'Automation name must be between 1 and 100 characters.' }, { status: 400 })
  if (taskTitle.length < 1 || taskTitle.length > 160) return NextResponse.json({ error: 'Follow-up title must be between 1 and 160 characters.' }, { status: 400 })
  if (!Number.isInteger(dueInDays) || dueInDays < 0 || dueInDays > 30) return NextResponse.json({ error: 'Due date must be between today and 30 days from today.' }, { status: 400 })

  const authorized = await authorizeAutomationWorkspace(workspaceId)
  if ('response' in authorized) return authorized.response

  const { data: existing, error: countError } = await authorized.auth.service
    .from('crm_automation_rules')
    .select('id')
    .eq('workspace_id', workspaceId)
  if (countError) return setupError(countError)
  if ((existing ?? []).length >= 20) return NextResponse.json({ error: 'A workspace can have at most 20 CRM automations.' }, { status: 409 })

  const { data, error } = await authorized.auth.service
    .from('crm_automation_rules')
    .insert({
      workspace_id: workspaceId,
      name,
      trigger_event: 'ticket_created',
      action_type: 'create_follow_up_task',
      config: { taskTitle, dueInDays },
      enabled: true,
      created_by: authorized.auth.user.id,
    })
    .select('id, name, trigger_event, action_type, config, enabled, created_at, updated_at')
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ rule: data }, { status: 201 })
}

export async function PATCH(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Automation update details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const ruleId = typeof body.ruleId === 'string' ? body.ruleId.trim() : ''
  if (!workspaceId || !ruleId || typeof body.enabled !== 'boolean') {
    return NextResponse.json({ error: 'Workspace id, rule id, and enabled state are required.' }, { status: 400 })
  }
  const authorized = await authorizeAutomationWorkspace(workspaceId)
  if ('response' in authorized) return authorized.response

  const { data, error } = await authorized.auth.service
    .from('crm_automation_rules')
    .update({ enabled: body.enabled, updated_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('id', ruleId)
    .select('id, name, trigger_event, action_type, config, enabled, created_at, updated_at')
    .maybeSingle()
  if (error) return setupError(error)
  if (!data) return NextResponse.json({ error: 'Automation not found in this workspace.' }, { status: 404 })
  return NextResponse.json({ rule: data })
}

export async function DELETE(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Automation details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const ruleId = typeof body.ruleId === 'string' ? body.ruleId.trim() : ''
  if (!workspaceId || !ruleId) return NextResponse.json({ error: 'Workspace and rule ids are required.' }, { status: 400 })
  const authorized = await authorizeAutomationWorkspace(workspaceId)
  if ('response' in authorized) return authorized.response

  const { data, error } = await authorized.auth.service
    .from('crm_automation_rules')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('id', ruleId)
    .select('id')
    .maybeSingle()
  if (error) return setupError(error)
  if (!data) return NextResponse.json({ error: 'Automation not found in this workspace.' }, { status: 404 })
  return NextResponse.json({ deleted: true })
}
