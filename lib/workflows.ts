/**
 * Workflows / automation builder (Phase 3 plan §3.1).
 *
 * Extends the narrow Phase 1 automation system (`crm_automation_rules`,
 * one trigger `ticket_created` → one action `create_follow_up_task`); it
 * does not replace it. The table still stores one `action_type` per rule
 * (the first action, kept for the check constraint and old rows); the
 * full ordered action list lives in `config.actions`. Legacy rules with
 * only `{ taskTitle, dueInDays }` in config keep working unchanged.
 *
 * Hard rules (plan §3.1, §6.7, §9 Q7):
 * - Rules NEVER email a prospect directly. There is no send action in
 *   the whitelist below and validation rejects one. The only outbound
 *   action is `enrol_in_sequence`, and sequences send manually under
 *   the Phase 2 daily cap and sending-hours window — enrolment itself
 *   sends nothing.
 * - Every action is written to `workflow_runs` BEFORE it runs, so a
 *   failed action is visible in the run log instead of silent. A rule
 *   whose conditions are unmet writes one `skipped` run.
 * - First triggers ship enabled (stage-changed → task, sequence-replied
 *   → pause + notify owner, form-submitted → task + enrol). Every other
 *   trigger exists in code but new rules using it default to disabled.
 * - Creating a rule sends nothing and changes no prospect; only a
 *   trigger firing runs actions.
 *
 * Trigger emission points wired today: prospect stage change and
 * deal won/lost (`app/api/pipeline`), sequence reply
 * (`app/api/email-events`), task completed (`app/api/tasks`), sequence
 * completed (`lib/sequence-sender`). Form and chat triggers are wired
 * by later Phase 3 parts through `emitFormSubmitted` / `emitChatEvent`
 * below — the hooks exist now so those parts only call them.
 */

import { recordActivityEvent } from '@/lib/activity-events'
import type { SupabaseClient } from '@supabase/supabase-js'
import { firstSendAt } from '@/lib/sequences'
import { scoreProspect } from '@/lib/lead-score'
import { isDealStage } from '@/lib/deals'
import { outcomeLeadIdCandidates, writeLeadOutcome } from '@/lib/lead-outcomes'

export const WORKFLOW_TRIGGERS = [
  'ticket_created',
  'prospect_stage_changed',
  'sequence_replied',
  'sequence_completed',
  'task_completed',
  'deal_won',
  'deal_lost',
  'form_submitted',
  'chat_started',
  'chat_missed',
] as const
export type WorkflowTrigger = (typeof WORKFLOW_TRIGGERS)[number]

/** Triggers that ship enabled (§9 Q7 approved defaults). Others default off. */
export const FIRST_WORKFLOW_TRIGGERS: readonly WorkflowTrigger[] = [
  'prospect_stage_changed',
  'sequence_replied',
  'form_submitted',
]

export const WORKFLOW_TRIGGER_LABELS: Record<WorkflowTrigger, string> = {
  ticket_created: 'Support ticket created',
  prospect_stage_changed: 'Prospect stage changed',
  sequence_replied: 'Sequence reply received',
  sequence_completed: 'Sequence completed',
  task_completed: 'Task completed',
  deal_won: 'Deal won',
  deal_lost: 'Deal lost',
  form_submitted: 'Form submitted',
  chat_started: 'Website chat started',
  chat_missed: 'Website chat missed',
}

/**
 * The action whitelist. Deliberately no email/message action: a rule
 * cannot contact a prospect except by enrolling them in a sequence,
 * which a human then sends manually (Phase 2 caps/hours govern).
 */
export const WORKFLOW_ACTION_TYPES = [
  'create_follow_up_task',
  'create_task',
  'send_internal_notification',
  'enrol_in_sequence',
  'pause_enrolment',
  'update_stage',
  'assign_owner',
  'create_deal',
] as const
export type WorkflowActionType = (typeof WORKFLOW_ACTION_TYPES)[number]

export const WORKFLOW_ACTION_LABELS: Record<WorkflowActionType, string> = {
  create_follow_up_task: 'Create a follow-up task',
  create_task: 'Create a task',
  send_internal_notification: 'Notify the owner (internal task)',
  enrol_in_sequence: 'Enrol in a sequence (sends nothing by itself)',
  pause_enrolment: 'Pause the sequence enrolment',
  update_stage: 'Move to a pipeline stage',
  assign_owner: 'Assign an owner',
  create_deal: 'Create / update the deal',
}

export type WorkflowAction = {
  type: WorkflowActionType
  taskTitle?: string
  dueInDays?: number
  message?: string
  sequenceId?: string
  stage?: string
  dealValue?: number | null
  assigneeId?: string
}

export const CONDITION_FIELDS = ['stage', 'previous_stage', 'score', 'deal_value', 'has_email', 'has_phone', 'has_website', 'has_named_contact', 'company', 'industry', 'location'] as const
export type ConditionField = (typeof CONDITION_FIELDS)[number]
export const CONDITION_OPERATORS = ['eq', 'neq', 'gt', 'gte', 'lt', 'lte', 'contains', 'is_true', 'is_false'] as const
export type ConditionOperator = (typeof CONDITION_OPERATORS)[number]

export type WorkflowCondition = {
  field: ConditionField
  operator: ConditionOperator
  value?: string | number | boolean | null
}

export type WorkflowFacts = {
  stage?: string | null
  previous_stage?: string | null
  score?: number | null
  deal_value?: number | null
  has_email?: boolean
  has_phone?: boolean
  has_website?: boolean
  has_named_contact?: boolean
  company?: string | null
  industry?: string | null
  location?: string | null
}

export type WorkflowRuleRow = {
  id: string
  workspace_id: string
  name: string
  trigger_event: string
  action_type: string
  config: Record<string, unknown> | null
  conditions?: unknown
  enabled: boolean
  created_by?: string | null
  created_at?: string
}

export type WorkflowEvent = {
  trigger: WorkflowTrigger
  workspaceId: string
  /** The user who owns the records the actions touch (actor / sequence owner). */
  userId: string
  leadId?: string | null
  enrollmentId?: string | null
  sequenceId?: string | null
  taskId?: string | null
  stage?: string | null
  previousStage?: string | null
  facts?: WorkflowFacts
}

export type WorkflowRunResult = {
  ruleId: string
  ruleName: string
  actionType: string
  status: 'succeeded' | 'failed' | 'skipped'
  detail: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Ordered actions for a rule: `config.actions` when present, else the legacy single action. */
export function ruleActions(rule: Pick<WorkflowRuleRow, 'action_type' | 'config'>): WorkflowAction[] {
  const config = isRecord(rule.config) ? rule.config : {}
  if (Array.isArray(config.actions)) {
    const actions = config.actions
      .filter(isRecord)
      .filter((action) => (WORKFLOW_ACTION_TYPES as readonly string[]).includes(String(action.type)))
      .map((action) => action as unknown as WorkflowAction)
    if (actions.length) return actions
  }
  return [{
    type: (WORKFLOW_ACTION_TYPES as readonly string[]).includes(rule.action_type)
      ? (rule.action_type as WorkflowActionType)
      : 'create_task',
    taskTitle: typeof config.taskTitle === 'string' ? config.taskTitle : undefined,
    dueInDays: typeof config.dueInDays === 'number' ? config.dueInDays : undefined,
    message: typeof config.message === 'string' ? config.message : undefined,
    sequenceId: typeof config.sequenceId === 'string' ? config.sequenceId : undefined,
    stage: typeof config.stage === 'string' ? config.stage : undefined,
  }]
}

export function parseConditions(value: unknown): WorkflowCondition[] {
  if (!Array.isArray(value)) return []
  return value
    .filter(isRecord)
    .filter((condition) =>
      (CONDITION_FIELDS as readonly string[]).includes(String(condition.field)) &&
      (CONDITION_OPERATORS as readonly string[]).includes(String(condition.operator)))
    .map((condition) => condition as unknown as WorkflowCondition)
}

function compare(actual: unknown, operator: ConditionOperator, expected: unknown): boolean {
  switch (operator) {
    case 'is_true': return actual === true
    case 'is_false': return actual !== true
    case 'eq': return String(actual ?? '').toLowerCase() === String(expected ?? '').toLowerCase()
    case 'neq': return String(actual ?? '').toLowerCase() !== String(expected ?? '').toLowerCase()
    case 'contains': return String(actual ?? '').toLowerCase().includes(String(expected ?? '').toLowerCase())
    case 'gt': return Number(actual) > Number(expected)
    case 'gte': return Number(actual) >= Number(expected)
    case 'lt': return Number(actual) < Number(expected)
    case 'lte': return Number(actual) <= Number(expected)
  }
}

/** All conditions must hold (AND). No conditions means the rule always fires. */
export function evaluateConditions(conditions: WorkflowCondition[], facts: WorkflowFacts): boolean {
  return conditions.every((condition) => compare(facts[condition.field], condition.operator, condition.value))
}

export type WorkflowRuleInput = {
  name: unknown
  triggerEvent: unknown
  actions: unknown
  conditions?: unknown
  enabled?: unknown
}

/** Validate a rule being created. Returns an error message, or null when valid. */
export function validateWorkflowRule(input: WorkflowRuleInput): string | null {
  if (typeof input.name !== 'string' || input.name.trim().length < 1 || input.name.trim().length > 100) {
    return 'Rule name must be between 1 and 100 characters.'
  }
  if (typeof input.triggerEvent !== 'string' || !(WORKFLOW_TRIGGERS as readonly string[]).includes(input.triggerEvent)) {
    return 'Choose a valid trigger.'
  }
  if (!Array.isArray(input.actions) || input.actions.length === 0) return 'Add at least one action.'
  if (input.actions.length > 5) return 'A rule can have at most 5 actions.'
  for (const [index, raw] of input.actions.entries()) {
    const label = `Action ${index + 1}`
    if (!isRecord(raw) || typeof raw.type !== 'string') return `${label}: choose an action.`
    if (/email|message|sms|whatsapp/i.test(raw.type) && raw.type !== 'send_internal_notification') {
      return `${label}: rules never email or message a prospect directly. Enrol them in a sequence instead — sending stays manual.`
    }
    if (!(WORKFLOW_ACTION_TYPES as readonly string[]).includes(raw.type)) return `${label}: choose a valid action.`
    if ((raw.type === 'create_task' || raw.type === 'create_follow_up_task')) {
      if (typeof raw.taskTitle !== 'string' || raw.taskTitle.trim().length < 1 || raw.taskTitle.trim().length > 160) {
        return `${label}: a task action needs a title (1–160 characters).`
      }
      if (raw.dueInDays !== undefined && (!Number.isInteger(raw.dueInDays) || Number(raw.dueInDays) < 0 || Number(raw.dueInDays) > 30)) {
        return `${label}: due date must be between today and 30 days from today.`
      }
    }
    if (raw.type === 'enrol_in_sequence' && (typeof raw.sequenceId !== 'string' || !raw.sequenceId.trim())) {
      return `${label}: choose the sequence to enrol in.`
    }
    if ((raw.type === 'update_stage' || raw.type === 'create_deal') && (typeof raw.stage !== 'string' || !isDealStage(raw.stage))) {
      return `${label}: choose a valid pipeline stage.`
    }
    if (raw.type === 'assign_owner' && (typeof raw.assigneeId !== 'string' || !raw.assigneeId.trim())) {
      return `${label}: choose who to assign.`
    }
    if (raw.type === 'send_internal_notification' && raw.message !== undefined &&
      (typeof raw.message !== 'string' || raw.message.trim().length > 300)) {
      return `${label}: keep the notification to 300 characters or fewer.`
    }
  }
  const conditions = input.conditions ?? []
  if (!Array.isArray(conditions)) return 'Conditions must be a list.'
  if (conditions.length > 5) return 'A rule can have at most 5 conditions.'
  for (const [index, raw] of conditions.entries()) {
    if (!isRecord(raw) ||
      !(CONDITION_FIELDS as readonly string[]).includes(String(raw.field)) ||
      !(CONDITION_OPERATORS as readonly string[]).includes(String(raw.operator))) {
      return `Condition ${index + 1}: choose a valid field and comparison.`
    }
  }
  return null
}

/** New rules on a first trigger default enabled; every other trigger defaults disabled (§9 Q7). */
export function defaultEnabledForTrigger(trigger: string): boolean {
  return (FIRST_WORKFLOW_TRIGGERS as readonly string[]).includes(trigger) || trigger === 'ticket_created'
}

/** The three approved starter rules (§9 Q7), offered in the builder as one-click creates. */
export const STARTER_WORKFLOW_RULES: { name: string; triggerEvent: WorkflowTrigger; actions: WorkflowAction[]; conditions: WorkflowCondition[] }[] = [
  {
    name: 'Stage changed to Contacted → follow-up task',
    triggerEvent: 'prospect_stage_changed',
    conditions: [{ field: 'stage', operator: 'eq', value: 'contacted' }],
    actions: [{ type: 'create_task', taskTitle: 'Follow up in 3 days', dueInDays: 3 }],
  },
  {
    name: 'Sequence reply → pause enrolment and notify owner',
    triggerEvent: 'sequence_replied',
    conditions: [],
    actions: [
      { type: 'pause_enrolment' },
      { type: 'send_internal_notification', message: 'A prospect replied to a sequence — enrolment paused, reply needs a human.' },
    ],
  },
  {
    name: 'Form submitted → task and enrol in sequence',
    triggerEvent: 'form_submitted',
    conditions: [],
    actions: [
      { type: 'create_task', taskTitle: 'Respond to the new form enquiry', dueInDays: 0 },
      { type: 'enrol_in_sequence', sequenceId: '' },
    ],
  },
]

/**
 * Facts for condition checks, from records the system already holds.
 * contact_enrichment.lead_id is the saved_leads row id (PR #40), so the
 * contact is read by the saved row's id, never by leads.id.
 */
async function loadFacts(supabase: SupabaseClient, event: WorkflowEvent): Promise<WorkflowFacts> {
  const facts: WorkflowFacts = { stage: event.stage ?? null, previous_stage: event.previousStage ?? null, ...event.facts }
  if (!event.leadId) return facts
  try {
    const { data: saved } = await supabase
      .from('saved_leads')
      .select('id, lead_id, company, industry, location, website, phone, emails')
      .eq('user_id', event.userId)
      .eq('lead_id', event.leadId)
      .maybeSingle()
    if (saved) {
      facts.company = facts.company ?? saved.company ?? null
      facts.industry = facts.industry ?? saved.industry ?? null
      facts.location = facts.location ?? saved.location ?? null
      facts.has_website = facts.has_website ?? Boolean(saved.website)
      facts.has_phone = facts.has_phone ?? Boolean(saved.phone)
      facts.has_email = facts.has_email ?? Boolean((saved.emails ?? []).length)
      const { data: contact } = await supabase
        .from('contact_enrichment')
        .select('contact_name, email, phone')
        .eq('user_id', event.userId)
        .eq('lead_id', saved.id)
        .maybeSingle()
      if (contact) {
        facts.has_named_contact = facts.has_named_contact ?? Boolean(contact.contact_name?.trim())
        facts.has_email = facts.has_email || Boolean(contact.email)
        facts.has_phone = facts.has_phone || Boolean(contact.phone)
      }
      if (facts.score === undefined || facts.score === null) {
        const { data: events } = await supabase
          .from('sequence_events')
          .select('event_type')
          .eq('user_id', event.userId)
          .eq('lead_id', event.leadId)
          .in('event_type', ['opened', 'clicked', 'replied'])
        const seen = new Set(((events ?? []) as { event_type: string }[]).map((row) => row.event_type))
        facts.score = scoreProspect({
          hasEmail: Boolean(facts.has_email),
          hasWebsite: Boolean(facts.has_website),
          hasNamedContact: Boolean(facts.has_named_contact),
          hasPhone: Boolean(facts.has_phone),
          openedSequenceEmail: seen.has('opened'),
          clickedSequenceEmail: seen.has('clicked'),
          repliedToSequenceEmail: seen.has('replied'),
        }).score
      }
    }
    if (facts.stage === null || facts.deal_value === undefined) {
      const { data: savedRow } = await supabase
        .from('saved_leads')
        .select('id')
        .eq('user_id', event.userId)
        .eq('lead_id', event.leadId)
        .limit(1)
        .maybeSingle()
      const { data: outcome } = await supabase
        .from('lead_outcomes')
        .select('stage, deal_value')
        .eq('user_id', event.userId)
        .in('lead_id', outcomeLeadIdCandidates(event.leadId, (savedRow as { id?: string } | null)?.id))
        .limit(1)
        .maybeSingle()
      if (outcome) {
        facts.stage = facts.stage ?? outcome.stage ?? null
        facts.deal_value = facts.deal_value ?? outcome.deal_value ?? null
      }
    }
  } catch (reason) {
    console.error('[workflows] fact load failed; conditions use trigger facts only', reason)
  }
  return facts
}

function fillTemplate(text: string, facts: WorkflowFacts): string {
  return text.replaceAll('{{company}}', facts.company ?? 'prospect')
}

/**
 * Drop duplicate rules (same trigger, conditions and actions) before
 * running: duplicated rule rows created identical tasks on every stage
 * move (11 Dec 2026: six identical workflow tasks). First rule wins.
 */
export function dedupeWorkflowRules<T extends WorkflowRuleRow>(rules: T[]): T[] {
  const seen = new Set<string>()
  return rules.filter((rule) => {
    const signature = JSON.stringify([
      rule.trigger_event,
      parseConditions(rule.conditions),
      ruleActions(rule),
    ])
    if (seen.has(signature)) return false
    seen.add(signature)
    return true
  })
}

async function executeAction(
  supabase: SupabaseClient,
  rule: WorkflowRuleRow,
  action: WorkflowAction,
  event: WorkflowEvent,
  facts: WorkflowFacts,
): Promise<string> {
  const now = new Date()
  switch (action.type) {
    case 'create_task':
    case 'create_follow_up_task': {
      const title = fillTemplate(action.taskTitle?.trim() || 'Follow up', facts)
      const dueInDays = Math.min(30, Math.max(0, action.dueInDays ?? 1))
      // Idempotent: re-firing (stage moved away and back, duplicate
      // emission) must not stack identical open tasks for one prospect.
      let existingQuery = supabase
        .from('tasks')
        .select('id')
        .eq('workspace_id', event.workspaceId)
        .eq('title', title)
        .contains('metadata', { workflowRuleId: rule.id })
        .not('status', 'in', '(done,completed,cancelled)')
        .limit(1)
      existingQuery = event.leadId ? existingQuery.eq('lead_id', event.leadId) : existingQuery.is('lead_id', null)
      const { data: existingTask } = await existingQuery.maybeSingle()
      if (existingTask) return `Task "${title}" already exists and is still open; not duplicated.`
      const { error } = await supabase.from('tasks').insert({
        lead_id: event.leadId ?? null,
        title,
        description: `Created by workflow rule "${rule.name}" (${WORKFLOW_TRIGGER_LABELS[event.trigger]}).`,
        due_at: new Date(now.getTime() + dueInDays * 86400000).toISOString(),
        priority: 'medium',
        status: 'todo',
        task_type: 'follow_up',
        workspace_id: event.workspaceId,
        metadata: { workflowRuleId: rule.id, trigger: event.trigger },
        created_by: event.userId,
        assigned_to: action.assigneeId || event.userId,
      })
      if (error) throw new Error(error.message)
      return `Task "${title}" created, due in ${dueInDays} day(s).`
    }
    case 'send_internal_notification': {
      // No notifications table exists; the internal notification is a
      // task in the owner's queue plus a timeline event. It never
      // emails the prospect (or anyone) by itself.
      const message = fillTemplate(action.message?.trim() || `Workflow "${rule.name}" fired for ${facts.company ?? 'a prospect'}.`, facts)
      const { error } = await supabase.from('tasks').insert({
        lead_id: event.leadId ?? null,
        title: message.slice(0, 160),
        description: `Internal notification from workflow rule "${rule.name}" (${WORKFLOW_TRIGGER_LABELS[event.trigger]}).`,
        due_at: now.toISOString(),
        priority: 'high',
        status: 'todo',
        task_type: 'internal',
        workspace_id: event.workspaceId,
        metadata: { workflowRuleId: rule.id, trigger: event.trigger, notification: true },
        created_by: event.userId,
        assigned_to: action.assigneeId || event.userId,
      })
      if (error) throw new Error(error.message)
      if (event.leadId) {
        await recordActivityEvent(supabase, {
          leadId: event.leadId,
          workspaceId: event.workspaceId,
          eventType: 'workflow_notification',
          summary: message,
          actorId: event.userId,
          details: { workflow_rule_id: rule.id },
        })
      }
      return 'Owner notified with an internal task.'
    }
    case 'enrol_in_sequence': {
      if (!event.leadId) throw new Error('No prospect on this trigger to enrol.')
      if (!action.sequenceId) throw new Error('The rule has no sequence chosen.')
      const { data: sequence } = await supabase
        .from('sequences')
        .select('id, status, name')
        .eq('id', action.sequenceId)
        .eq('user_id', event.userId)
        .maybeSingle()
      if (!sequence) throw new Error('The sequence in this rule no longer exists for the owner.')
      const { data: existing } = await supabase
        .from('sequence_enrollments')
        .select('id, status')
        .eq('sequence_id', action.sequenceId)
        .eq('lead_id', event.leadId)
        .maybeSingle()
      if (existing) return `Already enrolled in "${sequence.name}" (${existing.status}); nothing changed.`
      const { data: steps } = await supabase
        .from('sequence_steps')
        .select('delay_days')
        .eq('sequence_id', action.sequenceId)
        .order('step_order', { ascending: true })
        .limit(1)
      const { error } = await supabase.from('sequence_enrollments').insert({
        sequence_id: action.sequenceId,
        lead_id: event.leadId,
        user_id: event.userId,
        status: 'active',
        current_step: 1,
        next_send_at: firstSendAt(now, Number(steps?.[0]?.delay_days ?? 0)),
      })
      if (error) throw new Error(error.message)
      return `Enrolled in "${sequence.name}". Nothing sent — sequence sending stays manual (Phase 2 cap and hours).`
    }
    case 'pause_enrolment': {
      let query = supabase
        .from('sequence_enrollments')
        .update({ status: 'paused', next_send_at: null, updated_at: now.toISOString() })
        .eq('status', 'active')
      if (event.enrollmentId) query = query.eq('id', event.enrollmentId)
      else if (event.leadId && event.sequenceId) query = query.eq('lead_id', event.leadId).eq('sequence_id', event.sequenceId)
      else if (event.leadId) query = query.eq('lead_id', event.leadId)
      else throw new Error('No enrolment on this trigger to pause.')
      const { data, error } = await query.select('id')
      if (error) throw new Error(error.message)
      if (!data?.length) return 'No active enrolment to pause (already paused, replied, or finished — sending already stopped).'
      return `Paused ${data.length} enrolment(s).`
    }
    case 'update_stage':
    case 'create_deal': {
      if (!event.leadId) throw new Error('No prospect on this trigger.')
      const stage = action.stage && isDealStage(action.stage) ? action.stage : 'qualified'
      const { data: savedRow } = await supabase
        .from('saved_leads')
        .select('id')
        .eq('user_id', event.userId)
        .eq('lead_id', event.leadId)
        .limit(1)
        .maybeSingle()
      const { data: existing } = await supabase
        .from('lead_outcomes')
        .select('deal_value, next_action, next_action_at')
        .eq('user_id', event.userId)
        .in('lead_id', outcomeLeadIdCandidates(event.leadId, (savedRow as { id?: string } | null)?.id))
        .limit(1)
        .maybeSingle()
      const { error } = await writeLeadOutcome(supabase as never, {
        leadId: event.leadId,
        savedLeadRowId: (savedRow as { id?: string } | null)?.id ?? null,
        userId: event.userId,
        stage,
        dealValue: action.type === 'create_deal' && action.dealValue !== undefined
          ? action.dealValue
          : existing?.deal_value ?? 0,
        nextAction: existing?.next_action ?? null,
        nextActionAt: existing?.next_action_at ?? null,
      })
      if (error) throw new Error(error.message)
      return action.type === 'create_deal' ? `Deal set to ${stage}.` : `Stage moved to ${stage}.`
    }
    case 'assign_owner': {
      if (!action.assigneeId) throw new Error('The rule has no assignee chosen.')
      if (!event.leadId) throw new Error('No prospect on this trigger.')
      const { data: tasks, error: taskError } = await supabase
        .from('tasks')
        .update({ assigned_to: action.assigneeId, updated_at: now.toISOString() })
        .eq('lead_id', event.leadId)
        .eq('workspace_id', event.workspaceId)
        .not('status', 'in', '(done,completed)')
        .select('id')
      if (taskError) throw new Error(taskError.message)
      // Company owner where the CRM company record exists (best effort:
      // crm_companies comes from the automations migration backfill).
      await supabase
        .from('crm_companies')
        .update({ owner_id: action.assigneeId, updated_at: now.toISOString() })
        .eq('workspace_id', event.workspaceId)
        .eq('source_lead_id', event.leadId)
      return `Assigned ${tasks?.length ?? 0} open task(s) to the new owner.`
    }
  }
}

/**
 * Run every enabled rule for a trigger event. Never throws: a workflow
 * failure must not break the user action that fired the trigger (stage
 * change, task completion, …). Failures land in `workflow_runs`.
 */
export async function runWorkflows(supabase: SupabaseClient, event: WorkflowEvent): Promise<WorkflowRunResult[]> {
  const results: WorkflowRunResult[] = []
  let rules: WorkflowRuleRow[] = []
  try {
    // `conditions` exists only once migration 202612110002 has applied;
    // fall back to the pre-Phase-3 columns so legacy ticket rules and
    // the rest of the app keep working before it does.
    const withConditions = await supabase
      .from('crm_automation_rules')
      .select('id, workspace_id, name, trigger_event, action_type, config, conditions, enabled, created_by, created_at')
      .eq('workspace_id', event.workspaceId)
      .eq('trigger_event', event.trigger)
      .eq('enabled', true)
      .order('created_at', { ascending: true })
    if (withConditions.error) {
      const legacy = await supabase
        .from('crm_automation_rules')
        .select('id, workspace_id, name, trigger_event, action_type, config, enabled, created_by, created_at')
        .eq('workspace_id', event.workspaceId)
        .eq('trigger_event', event.trigger)
        .eq('enabled', true)
        .order('created_at', { ascending: true })
      if (legacy.error) {
        console.error('[workflows] rule lookup failed', legacy.error)
        return results
      }
      rules = (legacy.data ?? []) as WorkflowRuleRow[]
    } else {
      rules = (withConditions.data ?? []) as WorkflowRuleRow[]
    }
  } catch (reason) {
    console.error('[workflows] rule lookup failed', reason)
    return results
  }
  // Belt and braces: the query filters enabled=true, and so does this.
  rules = dedupeWorkflowRules(rules.filter((rule) => rule.enabled))
  if (!rules.length) return results

  const facts = await loadFacts(supabase, event)

  for (const rule of rules) {
    const actions = ruleActions(rule)
    const conditions = parseConditions(rule.conditions)
    if (!evaluateConditions(conditions, facts)) {
      await writeRun(supabase, rule, event, actions[0]?.type ?? rule.action_type, 'skipped', 'Conditions not met; rule did not fire.')
      results.push({ ruleId: rule.id, ruleName: rule.name, actionType: actions[0]?.type ?? rule.action_type, status: 'skipped', detail: 'Conditions not met.' })
      continue
    }
    for (const action of actions) {
      // Written BEFORE the action runs (plan §3.1): if the action then
      // fails, the run log already shows it was attempted.
      const runId = await writeRun(supabase, rule, event, action.type, 'running', '')
      try {
        const detail = await executeAction(supabase, rule, action, event, facts)
        await finishRun(supabase, runId, 'succeeded', detail)
        results.push({ ruleId: rule.id, ruleName: rule.name, actionType: action.type, status: 'succeeded', detail })
      } catch (reason) {
        const detail = reason instanceof Error ? reason.message : 'Action failed.'
        await finishRun(supabase, runId, 'failed', detail)
        results.push({ ruleId: rule.id, ruleName: rule.name, actionType: action.type, status: 'failed', detail })
      }
    }
  }
  return results
}

async function writeRun(
  supabase: SupabaseClient,
  rule: WorkflowRuleRow,
  event: WorkflowEvent,
  actionType: string,
  status: 'running' | 'skipped',
  detail: string,
): Promise<string | null> {
  try {
    const { data, error } = await supabase.from('workflow_runs').insert({
      rule_id: rule.id,
      workspace_id: event.workspaceId,
      trigger_event: event.trigger,
      trigger_object_type: event.leadId ? 'prospect' : event.taskId ? 'task' : event.enrollmentId ? 'enrolment' : null,
      trigger_object_id: event.leadId ?? event.taskId ?? event.enrollmentId ?? null,
      action_type: actionType,
      status,
      detail: detail ? { message: detail } : {},
      completed_at: status === 'skipped' ? new Date().toISOString() : null,
    }).select('id').single()
    if (error) {
      // Pre-migration the table does not exist yet; the action still
      // runs (legacy behaviour) but the missing trace is logged.
      console.error('[workflows] run log write failed (migration 202612110002 applied?)', error)
      return null
    }
    return data?.id ?? null
  } catch (reason) {
    console.error('[workflows] run log write failed', reason)
    return null
  }
}

async function finishRun(supabase: SupabaseClient, runId: string | null, status: 'succeeded' | 'failed', detail: string) {
  if (!runId) return
  try {
    await supabase.from('workflow_runs').update({
      status,
      detail: { message: detail },
      error: status === 'failed' ? detail : null,
      completed_at: new Date().toISOString(),
    }).eq('id', runId)
  } catch (reason) {
    console.error('[workflows] run log finish failed', reason)
  }
}

/** Fire-and-forget wrapper for emission points; never breaks the caller. */
export async function emitWorkflowEvent(supabase: SupabaseClient, event: WorkflowEvent): Promise<WorkflowRunResult[]> {
  try {
    return await runWorkflows(supabase, event)
  } catch (reason) {
    console.error('[workflows] emission failed', reason)
    return []
  }
}

/** Hook for the forms part (§3.3): call after a submission creates/links a prospect. */
export function emitFormSubmitted(supabase: SupabaseClient, event: Omit<WorkflowEvent, 'trigger'>) {
  return emitWorkflowEvent(supabase, { ...event, trigger: 'form_submitted' })
}

/** Hook for the live-chat part (§3.4): call on chat start / missed chat. */
export function emitChatEvent(supabase: SupabaseClient, trigger: 'chat_started' | 'chat_missed', event: Omit<WorkflowEvent, 'trigger'>) {
  return emitWorkflowEvent(supabase, { ...event, trigger })
}
