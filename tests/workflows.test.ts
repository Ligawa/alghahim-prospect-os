import { describe, expect, it } from 'vitest'
import {
  STARTER_WORKFLOW_RULES,
  WORKFLOW_ACTION_TYPES,
  defaultEnabledForTrigger,
  evaluateConditions,
  ruleActions,
  runWorkflows,
  validateWorkflowRule,
} from '@/lib/workflows'
import { fakeSupabase } from './helpers/fake-supabase'

const baseRule = {
  id: 'rule-1',
  workspace_id: 'ws-1',
  name: 'Contacted → follow up',
  trigger_event: 'prospect_stage_changed',
  action_type: 'create_task',
  config: { actions: [{ type: 'create_task', taskTitle: 'Follow up in 3 days', dueInDays: 3 }] },
  conditions: [{ field: 'stage', operator: 'eq', value: 'contacted' }],
  enabled: true,
  created_by: 'user-1',
  created_at: '2026-12-11T00:00:00Z',
}

describe('workflow validation — rules never email a prospect (§3.1)', () => {
  it('has no email/message action in the whitelist', () => {
    for (const type of WORKFLOW_ACTION_TYPES) {
      expect(type).not.toMatch(/send_email|send_message|sms|whatsapp/)
    }
    expect(WORKFLOW_ACTION_TYPES).toContain('enrol_in_sequence')
  })

  it('rejects a send-email action with the manual-sending explanation', () => {
    const error = validateWorkflowRule({
      name: 'Sneaky',
      triggerEvent: 'prospect_stage_changed',
      actions: [{ type: 'send_email', taskTitle: 'Hi' }],
    })
    expect(error).toMatch(/never email or message a prospect directly/)
  })

  it('accepts the three approved starter rules (form starter needs a sequence chosen)', () => {
    for (const starter of STARTER_WORKFLOW_RULES) {
      const actions = starter.actions.map((action) =>
        action.type === 'enrol_in_sequence' ? { ...action, sequenceId: 'seq-1' } : action)
      expect(validateWorkflowRule({ name: starter.name, triggerEvent: starter.triggerEvent, actions, conditions: starter.conditions })).toBeNull()
    }
  })

  it('first triggers default enabled, other triggers default disabled (§9 Q7)', () => {
    expect(defaultEnabledForTrigger('prospect_stage_changed')).toBe(true)
    expect(defaultEnabledForTrigger('sequence_replied')).toBe(true)
    expect(defaultEnabledForTrigger('form_submitted')).toBe(true)
    expect(defaultEnabledForTrigger('deal_won')).toBe(false)
    expect(defaultEnabledForTrigger('chat_started')).toBe(false)
    expect(defaultEnabledForTrigger('task_completed')).toBe(false)
  })

  it('legacy ticket rules keep their single action', () => {
    expect(ruleActions({ action_type: 'create_follow_up_task', config: { taskTitle: 'Review', dueInDays: 1 } }))
      .toEqual([{ type: 'create_follow_up_task', taskTitle: 'Review', dueInDays: 1 }])
  })
})

describe('evaluateConditions', () => {
  it('score above 50 does not fire at 40 (plan acceptance)', () => {
    expect(evaluateConditions([{ field: 'score', operator: 'gt', value: 50 }], { score: 40 })).toBe(false)
    expect(evaluateConditions([{ field: 'score', operator: 'gt', value: 50 }], { score: 80 })).toBe(true)
  })

  it('stage and has-email conditions combine with AND', () => {
    const conditions = [
      { field: 'stage' as const, operator: 'eq' as const, value: 'new' },
      { field: 'has_email' as const, operator: 'is_true' as const },
    ]
    expect(evaluateConditions(conditions, { stage: 'new', has_email: true })).toBe(true)
    expect(evaluateConditions(conditions, { stage: 'new', has_email: false })).toBe(false)
  })
})

describe('runWorkflows', () => {
  it('stage change to Contacted creates the task, run log written before the action', async () => {
    const { client, writes } = fakeSupabase({
      crm_automation_rules: { rows: [baseRule] },
      workflow_runs: { rows: [{ id: 'run-1' }] },
      saved_leads: { rows: [] },
      lead_outcomes: { rows: [] },
    })
    const results = await runWorkflows(client, {
      trigger: 'prospect_stage_changed', workspaceId: 'ws-1', userId: 'user-1',
      leadId: 'lead-1', stage: 'contacted', previousStage: 'new',
    })
    expect(results).toEqual([expect.objectContaining({ status: 'succeeded', actionType: 'create_task' })])
    const runWrite = writes.findIndex((write) => write.table === 'workflow_runs' && write.op === 'insert')
    const taskWrite = writes.findIndex((write) => write.table === 'tasks' && write.op === 'insert')
    expect(runWrite).toBeGreaterThanOrEqual(0)
    expect(taskWrite).toBeGreaterThan(runWrite)
    const task = writes[taskWrite].payload as { title: string; lead_id: string }
    expect(task.title).toBe('Follow up in 3 days')
    expect(task.lead_id).toBe('lead-1')
    // Run finished as succeeded.
    expect(writes.some((write) => write.table === 'workflow_runs' && write.op === 'update' &&
      (write.payload as { status: string }).status === 'succeeded')).toBe(true)
  })

  it('unmet condition writes a skipped run and creates nothing', async () => {
    const { client, writesTo } = fakeSupabase({
      crm_automation_rules: { rows: [{ ...baseRule, conditions: [{ field: 'score', operator: 'gt', value: 50 }] }] },
      workflow_runs: { rows: [{ id: 'run-1' }] },
    })
    const results = await runWorkflows(client, {
      trigger: 'prospect_stage_changed', workspaceId: 'ws-1', userId: 'user-1',
      stage: 'contacted', facts: { score: 40 },
    })
    expect(results[0].status).toBe('skipped')
    expect(writesTo('tasks', 'insert')).toHaveLength(0)
    const run = writesTo('workflow_runs', 'insert')[0].payload as { status: string }
    expect(run.status).toBe('skipped')
  })

  it('a disabled rule does nothing', async () => {
    const { client, writes } = fakeSupabase({
      crm_automation_rules: { rows: [{ ...baseRule, enabled: false }] },
      workflow_runs: { rows: [{ id: 'run-1' }] },
    })
    const results = await runWorkflows(client, {
      trigger: 'prospect_stage_changed', workspaceId: 'ws-1', userId: 'user-1', stage: 'contacted',
    })
    expect(results).toEqual([])
    expect(writes).toEqual([])
  })

  it('sequence reply pauses the enrolment and notifies the owner, in order', async () => {
    const rule = {
      ...baseRule,
      name: 'Reply → pause + notify',
      trigger_event: 'sequence_replied',
      action_type: 'pause_enrolment',
      conditions: [],
      config: { actions: [{ type: 'pause_enrolment' }, { type: 'send_internal_notification', message: 'Reply needs a human' }] },
    }
    const { client, writes, writesTo } = fakeSupabase({
      crm_automation_rules: { rows: [rule] },
      workflow_runs: { rows: [{ id: 'run-1' }] },
      sequence_enrollments: { rows: [{ id: 'enr-1' }] },
      saved_leads: { rows: [] },
      lead_outcomes: { rows: [] },
    })
    const results = await runWorkflows(client, {
      trigger: 'sequence_replied', workspaceId: 'ws-1', userId: 'user-1',
      leadId: 'lead-1', enrollmentId: 'enr-1', sequenceId: 'seq-1',
    })
    expect(results.map((result) => result.actionType)).toEqual(['pause_enrolment', 'send_internal_notification'])
    expect(results.every((result) => result.status === 'succeeded')).toBe(true)
    const pause = writesTo('sequence_enrollments', 'update')[0].payload as { status: string }
    expect(pause.status).toBe('paused')
    const notification = writesTo('tasks', 'insert')[0].payload as { title: string; task_type: string }
    expect(notification.title).toBe('Reply needs a human')
    expect(notification.task_type).toBe('internal')
    // No email-shaped write anywhere.
    expect(writes.some((write) => /email/.test(write.table))).toBe(false)
  })

  it('enrol_in_sequence enrols without sending anything', async () => {
    const rule = {
      ...baseRule,
      name: 'Form → enrol',
      trigger_event: 'form_submitted',
      action_type: 'enrol_in_sequence',
      conditions: [],
      config: { actions: [{ type: 'enrol_in_sequence', sequenceId: 'seq-1' }] },
    }
    const { client, writes, writesTo } = fakeSupabase({
      crm_automation_rules: { rows: [rule] },
      workflow_runs: { rows: [{ id: 'run-1' }] },
      sequences: { rows: [{ id: 'seq-1', name: 'Welcome', status: 'active' }] },
      sequence_enrollments: { rows: [] },
      sequence_steps: { rows: [{ delay_days: 0 }] },
      saved_leads: { rows: [] },
      lead_outcomes: { rows: [] },
    })
    const results = await runWorkflows(client, {
      trigger: 'form_submitted', workspaceId: 'ws-1', userId: 'user-1', leadId: 'lead-1',
    })
    expect(results[0].status).toBe('succeeded')
    expect(results[0].detail).toMatch(/Nothing sent/)
    expect(writesTo('sequence_enrollments', 'insert')).toHaveLength(1)
    expect(writes.some((write) => write.table === 'sequence_events' || write.table === 'email_events')).toBe(false)
  })
})
