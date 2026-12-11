import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'
import {
  defaultEnabledForTrigger,
  parseConditions,
  ruleActions,
  validateWorkflowRule,
  type WorkflowAction,
} from '@/lib/workflows'

const ADMIN_ROLES = new Set(['workspace_admin', 'workspace_owner', 'admin', 'owner', 'manager'])
const RULE_COLUMNS = 'id, name, trigger_event, action_type, config, conditions, enabled, created_at, updated_at'
const LEGACY_RULE_COLUMNS = 'id, name, trigger_event, action_type, config, enabled, created_at, updated_at'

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

/**
 * Rules list, or the run log for one rule (`?ruleId=`, last 50 runs).
 * `conditions` / `workflow_runs` exist only once migration
 * 202612110002 has applied; before that the list falls back to the
 * legacy columns and the run log reports itself as not set up yet
 * instead of failing the page.
 */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  const ruleId = params.get('ruleId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorizeAutomationWorkspace(workspaceId)
  if ('response' in authorized) return authorized.response
  const service = authorized.auth.service

  if (ruleId) {
    const { data, error } = await service
      .from('workflow_runs')
      .select('id, rule_id, trigger_event, trigger_object_type, trigger_object_id, action_type, status, detail, error, created_at, completed_at')
      .eq('workspace_id', workspaceId)
      .eq('rule_id', ruleId)
      .order('created_at', { ascending: false })
      .limit(50)
    if (error) {
      const missing = error.code === '42P01' || error.code === 'PGRST205'
      return NextResponse.json({
        runs: [],
        error: missing ? 'The run log is not set up yet. Apply the Phase 3 migration, then reload.' : 'The run log could not be loaded.',
      }, { status: missing ? 503 : 500 })
    }
    return NextResponse.json({ runs: data ?? [] })
  }

  const withConditions = await service
    .from('crm_automation_rules')
    .select(RULE_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
  if (!withConditions.error) {
    return NextResponse.json({
      rules: (withConditions.data ?? []).map((rule) => ({
        ...rule,
        actions: ruleActions(rule as never),
        conditions: parseConditions((rule as { conditions?: unknown }).conditions),
      })),
      phase3Ready: true,
    })
  }
  const legacy = await service
    .from('crm_automation_rules')
    .select(LEGACY_RULE_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
  if (legacy.error) return setupError(legacy.error)
  return NextResponse.json({
    rules: (legacy.data ?? []).map((rule) => ({ ...rule, actions: ruleActions(rule as never), conditions: [] })),
    phase3Ready: false,
  })
}

/**
 * Create a rule. Accepts the Phase 3 builder shape
 * ({ name, triggerEvent, conditions, actions, enabled }) and the legacy
 * ticket-rule shape ({ name, taskTitle, dueInDays }). Creating a rule
 * sends nothing and changes no prospect until its trigger fires; rules
 * never email a prospect (validation rejects any send action).
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Automation details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })

  const legacyShape = body.triggerEvent === undefined && body.actions === undefined
  const triggerEvent = legacyShape ? 'ticket_created' : body.triggerEvent
  const actions: WorkflowAction[] = legacyShape
    ? [{ type: 'create_follow_up_task', taskTitle: typeof body.taskTitle === 'string' ? body.taskTitle : '', dueInDays: Number(body.dueInDays ?? 1) }]
    : (Array.isArray(body.actions) ? body.actions : []) as WorkflowAction[]
  const conditions = parseConditions(body.conditions ?? [])
  if (Array.isArray(body.conditions) && conditions.length !== body.conditions.length) {
    return NextResponse.json({ error: 'One of the conditions is not valid.' }, { status: 400 })
  }
  const validationError = validateWorkflowRule({ name: body.name, triggerEvent, actions, conditions })
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })
  const name = String(body.name).trim()
  const enabled = typeof body.enabled === 'boolean' ? body.enabled : defaultEnabledForTrigger(String(triggerEvent))

  const authorized = await authorizeAutomationWorkspace(workspaceId)
  if ('response' in authorized) return authorized.response
  const service = authorized.auth.service

  const { data: existing, error: countError } = await service
    .from('crm_automation_rules')
    .select('id')
    .eq('workspace_id', workspaceId)
  if (countError) return setupError(countError)
  if ((existing ?? []).length >= 20) return NextResponse.json({ error: 'A workspace can have at most 20 CRM automations.' }, { status: 409 })

  // An enrol action must point at the creator's own sequence (sequences
  // are per-user); checked now so a broken rule is refused at save time.
  for (const action of actions) {
    if (action.type === 'enrol_in_sequence') {
      const { data: sequence } = await service
        .from('sequences')
        .select('id')
        .eq('id', action.sequenceId ?? '')
        .eq('user_id', authorized.auth.user.id)
        .maybeSingle()
      if (!sequence) return NextResponse.json({ error: 'Choose one of your sequences for the enrol action.' }, { status: 400 })
    }
  }

  const base = {
    workspace_id: workspaceId,
    name,
    trigger_event: String(triggerEvent),
    action_type: actions[0].type,
    config: {
      actions,
      // Legacy fields kept so older UI/rows read the same task details.
      taskTitle: actions.find((action) => action.taskTitle)?.taskTitle ?? null,
      dueInDays: actions.find((action) => action.dueInDays !== undefined)?.dueInDays ?? null,
    },
    enabled,
    created_by: authorized.auth.user.id,
  }
  const inserted = await service
    .from('crm_automation_rules')
    .insert({ ...base, conditions })
    .select(RULE_COLUMNS)
    .single()
  if (!inserted.error && inserted.data) {
    return NextResponse.json({ rule: { ...inserted.data, actions, conditions } }, { status: 201 })
  }
  // Pre-migration fallback: only the legacy ticket rule can be stored.
  const missingColumn = inserted.error?.code === '42703' || inserted.error?.code === 'PGRST204'
  const checkViolation = inserted.error?.code === '23514'
  if ((missingColumn || checkViolation) && triggerEvent !== 'ticket_created') {
    return NextResponse.json({
      error: 'Workflow rules need the Phase 3 migration (202612110002) applied first. Until then only support-ticket rules can be created.',
    }, { status: 503 })
  }
  if (!missingColumn && !checkViolation) return setupError(inserted.error ?? {})
  const legacyInsert = await service
    .from('crm_automation_rules')
    .insert(base)
    .select(LEGACY_RULE_COLUMNS)
    .single()
  if (legacyInsert.error) return setupError(legacyInsert.error)
  return NextResponse.json({ rule: { ...legacyInsert.data, actions, conditions: [] } }, { status: 201 })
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

  const updated = await authorized.auth.service
    .from('crm_automation_rules')
    .update({ enabled: body.enabled, updated_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('id', ruleId)
    .select(RULE_COLUMNS)
    .maybeSingle()
  if (!updated.error && updated.data) {
    return NextResponse.json({ rule: { ...updated.data, actions: ruleActions(updated.data as never), conditions: parseConditions((updated.data as { conditions?: unknown }).conditions) } })
  }
  if (updated.error && updated.error.code !== '42703' && updated.error.code !== 'PGRST204') return setupError(updated.error)
  const legacy = await authorized.auth.service
    .from('crm_automation_rules')
    .update({ enabled: body.enabled, updated_at: new Date().toISOString() })
    .eq('workspace_id', workspaceId)
    .eq('id', ruleId)
    .select(LEGACY_RULE_COLUMNS)
    .maybeSingle()
  if (legacy.error) return setupError(legacy.error)
  if (!legacy.data) return NextResponse.json({ error: 'Automation not found in this workspace.' }, { status: 404 })
  return NextResponse.json({ rule: { ...legacy.data, actions: ruleActions(legacy.data as never), conditions: [] } })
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
