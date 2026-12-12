import { vi } from 'vitest'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
vi.mock('nodemailer', () => ({
  default: { createTransport: () => ({ sendMail: async () => ({ messageId: 'test' }) }) },
}))
import { describe, expect, it } from 'vitest'
import { enrolmentFirstSendAt } from '@/lib/sequence-sender'
import { firstSendAt, isInsideSendingHours, nextSendAtAfterStep } from '@/lib/sequences'

describe('isInsideSendingHours (sequences)', () => {
  it('accepts a weekday morning in Nairobi', () => {
    // Monday 2026-12-14 10:00 EAT = 07:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-14T07:00:00Z'))).toBe(true)
  })

  it('rejects a weekday evening in Nairobi', () => {
    // Monday 2026-12-14 18:00 EAT = 15:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-14T15:00:00Z'))).toBe(false)
  })

  it('rejects Saturday even at midday', () => {
    // Saturday 2026-12-19 12:00 EAT = 09:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-19T09:00:00Z'))).toBe(false)
  })

  it('rejects Sunday', () => {
    // Sunday 2026-12-20 10:00 EAT = 07:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-20T07:00:00Z'))).toBe(false)
  })

  it('accepts exactly 08:00 and rejects exactly 17:00', () => {
    expect(isInsideSendingHours(new Date('2026-12-14T05:00:00Z'))).toBe(true)
    expect(isInsideSendingHours(new Date('2026-12-14T14:00:00Z'))).toBe(false)
  })
})

describe('firstSendAt and nextSendAtAfterStep', () => {
  it('schedules the first step after its delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(firstSendAt(now, 2)).toBe(new Date('2026-12-13T06:00:00Z').toISOString())
  })

  it('schedules the next step after the current step delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(nextSendAtAfterStep(now, 3)).toBe(new Date('2026-12-14T06:00:00Z').toISOString())
  })
})

describe('enrolmentFirstSendAt', () => {
  it('returns a valid ISO time at or after now for a zero delay', () => {
    const before = Date.now()
    const sendAt = new Date(enrolmentFirstSendAt(0)).getTime()
    expect(sendAt).toBeGreaterThanOrEqual(before)
    expect(sendAt).toBeLessThanOrEqual(Date.now() + 5000)
  })

  it('returns a time about two days out for a two-day delay', () => {
    const before = Date.now()
    const sendAt = new Date(enrolmentFirstSendAt(2)).getTime()
    expect(sendAt - before).toBeGreaterThanOrEqual(2 * 86400000 - 5000)
    expect(sendAt - before).toBeLessThanOrEqual(2 * 86400000 + 5000)
  })
})

import { processDueSequenceSteps } from '@/lib/sequence-sender'
import { afterEach, beforeEach } from 'vitest'

type Recorded = { table: string; op: string; payload?: unknown }

/**
 * Minimal chainable Supabase fake: every query resolves from the table
 * fixtures; inserts/updates are recorded for assertions.
 */
function fakeSupabase(fixtures: Record<string, unknown>, recorded: Recorded[]) {
  const eqCalls: { table: string; column: string; value: unknown }[] = []
  function builder(table: string) {
    const query: Record<string, unknown> = {}
    const chain = () => query
    for (const method of ['select', 'lte', 'gte', 'order', 'limit', 'in', 'or', 'not', 'range', 'overlaps']) query[method] = vi.fn(chain)
    query.eq = vi.fn((column: string, value: unknown) => {
      eqCalls.push({ table, column, value })
      return query
    })
    query.maybeSingle = vi.fn(async () => ({ data: fixtures[table] ?? null, error: null }))
    query.insert = vi.fn(async (payload: unknown) => {
      recorded.push({ table, op: 'insert', payload })
      return { data: null, error: null }
    })
    query.update = vi.fn((payload: unknown) => {
      recorded.push({ table, op: 'update', payload })
      return query
    })
    query.then = (resolve: (value: { data: unknown; error: null; count?: number }) => void) =>
      resolve({ data: Array.isArray(fixtures[table]) ? fixtures[table] : fixtures[table] ? [fixtures[table]] : null, error: null, count: 0 })
    return query
  }
  return {
    from: (table: string) => builder(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'claim_due_enrollment') return { data: true, error: null }
      if (fn === 'claim_usage') return { data: { allowed: true, used: Number(args.p_quantity ?? 1) }, error: null }
      return { data: null, error: { message: 'unknown rpc' } }
    },
    eqCalls,
  }
}

const LEAD_ID = '11111111-1111-4111-8111-111111111111'
const SAVED_ROW_ID = '22222222-2222-4222-8222-222222222222'
const enrollment = {
  id: 'enroll-1',
  sequence_id: 'seq-1',
  lead_id: LEAD_ID,
  user_id: 'user-1',
  status: 'active',
  current_step: 1,
  next_send_at: '2026-12-14T06:00:00.000Z',
}
const sequence = { id: 'seq-1', status: 'active', workspace_id: 'ws-1', user_id: 'user-1' }

describe('processDueSequenceSteps failure handling (11 Dec 2026 audit)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // Monday 2026-12-14 10:00 EAT — inside sending hours.
    vi.setSystemTime(new Date('2026-12-14T07:00:00Z'))
  })
  afterEach(() => vi.useRealTimers())

  it('does not advance the enrollment when workspace SMTP settings are missing', async () => {
    const recorded: Recorded[] = []
    const supabase = fakeSupabase({
      sequence_enrollments: [enrollment],
      sequences: sequence,
      sequence_steps: [{ id: 'step-1', step_order: 1, step_type: 'email', delay_days: 0, subject: 'Hi', body: 'Body', task_text: null, template_id: null, variant_b_subject: null, variant_b_body: null }],
      contact_preferences: null,
      saved_leads: [{ id: SAVED_ROW_ID, lead_id: LEAD_ID, user_id: 'user-1' }],
      contact_enrichment: { lead_id: SAVED_ROW_ID, user_id: 'user-1', email: 'wilsonligawa@gmail.com', email_verified: true, contact_name: 'Wilson' },
      leads: { company: 'TEST', phone: null, website: null },
      workspace_smtp_settings: null,
    }, recorded)

    const result = await processDueSequenceSteps(supabase as never, { sequenceId: 'seq-1' })

    expect(result.failed).toBe(1)
    expect(result.sent).toBe(0)
    expect(result.skipped).toBe(0)
    // No enrollment update = step not advanced, retries next run.
    expect(recorded.filter((entry) => entry.table === 'sequence_enrollments' && ('current_step' in ((entry.payload as Record<string, unknown>) ?? {}) || 'status' in ((entry.payload as Record<string, unknown>) ?? {})))).toEqual([])
    const failureEvent = recorded.find((entry) => entry.table === 'sequence_events')
    expect(failureEvent?.payload).toMatchObject({ event_type: 'skipped', detail: { failure: true, reason: 'workspace SMTP settings missing' } })
    // Reaching the SMTP check proves the verified contact was found:
    // enrolment leads.id was resolved to the saved row id first.
    expect(supabase.eqCalls).toContainEqual({ table: 'saved_leads', column: 'lead_id', value: LEAD_ID })
    expect(supabase.eqCalls).toContainEqual({ table: 'contact_enrichment', column: 'lead_id', value: SAVED_ROW_ID })
    expect(supabase.eqCalls.filter((call) => call.table === 'contact_enrichment' && call.value === LEAD_ID)).toEqual([])
  })

  it('skips the email step when there is no saved row to resolve a contact from', async () => {
    const recorded: Recorded[] = []
    const supabase = fakeSupabase({
      sequence_enrollments: [enrollment],
      sequences: sequence,
      sequence_steps: [{ id: 'step-1', step_order: 1, step_type: 'email', delay_days: 0, subject: 'Hi', body: 'Body', task_text: null, template_id: null, variant_b_subject: null, variant_b_body: null }],
      contact_preferences: null,
      saved_leads: [],
      contact_enrichment: { lead_id: SAVED_ROW_ID, user_id: 'user-1', email: 'wilsonligawa@gmail.com', email_verified: true, contact_name: 'Wilson' },
      leads: { company: 'TEST', phone: null, website: null },
      workspace_smtp_settings: null,
    }, recorded)

    const result = await processDueSequenceSteps(supabase as never, { sequenceId: 'seq-1' })

    expect(result.skipped).toBe(1)
    expect(result.failed).toBe(0)
    expect(result.sent).toBe(0)
    const skipEvent = recorded.find((entry) => entry.table === 'sequence_events')
    expect(skipEvent?.payload).toMatchObject({ event_type: 'skipped', detail: { reason: 'no email on file' } })
    expect(supabase.eqCalls.filter((call) => call.table === 'contact_enrichment')).toEqual([])
  })

  it('creates sequence tasks with due_at set so they reach the Task queue', async () => {
    const recorded: Recorded[] = []
    const supabase = fakeSupabase({
      sequence_enrollments: [enrollment],
      sequences: sequence,
      sequence_steps: [{ id: 'step-1', step_order: 1, step_type: 'task', delay_days: 0, subject: null, body: null, task_text: 'TEST task', template_id: null, variant_b_subject: null, variant_b_body: null }],
      leads: { phone: null },
    }, recorded)

    const result = await processDueSequenceSteps(supabase as never, { sequenceId: 'seq-1' })

    expect(result.sent).toBe(1)
    expect(result.failed).toBe(0)
    const taskInsert = recorded.find((entry) => entry.table === 'tasks' && entry.op === 'insert')
    expect(taskInsert?.payload).toMatchObject({ title: 'TEST task', due_at: '2026-12-14T07:00:00.000Z' })
    // Timeline event so sequence tasks count on the dashboard activity
    // chart, which reads activity_events (11 Dec 2026 empty-chart fix).
    const activityInsert = recorded.find((entry) => entry.table === 'activity_events' && entry.op === 'insert')
    expect(activityInsert?.payload).toEqual([{
      lead_id: LEAD_ID,
      event_type: 'task_created',
      details: {
        sequence_id: 'seq-1', enrollment_id: 'enroll-1', step: 1, task_type: 'follow_up',
        summary: 'Created task: TEST task', actor_id: 'user-1',
      },
      created_at: expect.any(String),
    }])
  })

  it('records a timeline event when a sequence email sends', async () => {
    const recorded: Recorded[] = []
    const supabase = fakeSupabase({
      sequence_enrollments: [enrollment],
      sequences: sequence,
      sequence_steps: [{ id: 'step-1', step_order: 1, step_type: 'email', delay_days: 0, subject: 'Hi', body: 'Body', task_text: null, template_id: null, variant_b_subject: null, variant_b_body: null }],
      contact_preferences: null,
      saved_leads: [{ id: SAVED_ROW_ID, lead_id: LEAD_ID, user_id: 'user-1' }],
      contact_enrichment: { lead_id: SAVED_ROW_ID, user_id: 'user-1', email: 'wilsonligawa@gmail.com', email_verified: true, contact_name: 'Wilson' },
      leads: { company: 'TEST', phone: null, website: null },
      workspace_smtp_settings: { host: 'smtp.example.test', port: 587, username: 'u', password_encrypted: encryptSmtpPassword('pw'), encryption: 'starttls', from_name: 'Alghahim', from_email: 'info@alghahim.co.ke' },
    }, recorded)

    const result = await processDueSequenceSteps(supabase as never, { sequenceId: 'seq-1' })

    expect(result.sent).toBe(1)
    const activityInsert = recorded.find((entry) => entry.table === 'activity_events' && entry.op === 'insert')
    expect(activityInsert?.payload).toEqual([{
      lead_id: LEAD_ID,
      event_type: 'sequence_email_sent',
      details: {
        sequence_id: 'seq-1', enrollment_id: 'enroll-1', step: 1,
        summary: 'Sequence email sent to TEST (step 1).', actor_id: 'user-1',
      },
      created_at: expect.any(String),
    }])
  })
})
