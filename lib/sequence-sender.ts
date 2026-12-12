/**
 * Sequence sending (Phase 2 plan §3.1).
 * Builds on the campaign system without replacing it: email steps reuse the
 * workspace SMTP setup, the unsubscribe footer and headers, the contact
 * preference checks and the Bird SMS sender from lib/campaign-sender.ts.
 * Task and call steps create tasks through the existing `tasks` table.
 *
 * Safety brakes (plan §3.1):
 * - Steps send only inside sending hours (weekdays 08:00–17:00 EAT).
 * - A daily cap of 50 sequence emails a day per user (plan §9 question 5
 *   suggestion). The run stops when the cap is reached; nothing is dropped.
 * - A prospect with no email skips email steps and keeps task/call steps.
 * - Infrastructure failures (no workspace, no SMTP settings, SMTP send
 *   error, task insert error) do NOT advance the enrollment and are
 *   recorded as failure events, so the step is retried on the next run
 *   instead of being silently lost (11 Dec 2026 audit fix).
 * - Reply detection is NOT built (plan §9 question 3, unanswered): an
 *   enrollment pauses only when the user pauses it, or when a reply event
 *   arrives through the email-events endpoint.
 * - No tracking pixel or link is added to any email in Phase 2. Opens and
 *   clicks are recorded only when they arrive through the email-events
 *   endpoint, the same way campaigns record them today.
 */

import nodemailer from 'nodemailer'
import { createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
import { birdConfigured, sendBirdSms } from '@/lib/bird'
import { normalizeKenyanMobile } from '@/lib/phone'
import { emailBody, emailHeaders } from '@/lib/campaign-sender'
import { resolveSavedLeadRowId } from '@/lib/contact-enrichment'
import {
  assignVariant,
  firstSendAt,
  isInsideSendingHours,
  nextSendAtAfterStep,
  substituteTemplateVariables,
} from '@/lib/sequences'
import { emitWorkflowEvent } from '@/lib/workflows'
import { recordActivityEvent } from '@/lib/activity-events'
import { checkOutreachProtection, recordOutreachClaim } from '@/lib/outreach-protection'
import { authorizeEmailSend, claimEnrollment, releaseEnrollmentClaim } from '@/lib/email-send-gate'

type Service = ReturnType<typeof createServiceClient>

type StepRow = {
  id: string
  step_order: number
  step_type: 'email' | 'task' | 'call'
  delay_days: number
  subject: string | null
  body: string | null
  task_text: string | null
  template_id: string | null
  variant_b_subject: string | null
  variant_b_body: string | null
}

type EnrollmentRow = {
  id: string
  sequence_id: string
  lead_id: string
  user_id: string
  status: string
  current_step: number
  next_send_at: string | null
}

type SequenceRow = { id: string; status: string; workspace_id: string | null; user_id: string }

async function recordEvent(
  supabase: Service,
  enrollment: EnrollmentRow,
  eventType: string,
  variant: 'A' | 'B' | null,
  detail: Record<string, unknown>,
) {
  await supabase.from('sequence_events').insert({
    enrollment_id: enrollment.id,
    sequence_id: enrollment.sequence_id,
    user_id: enrollment.user_id,
    lead_id: enrollment.lead_id,
    event_type: eventType,
    variant,
    detail,
  })
}

async function advanceEnrollment(supabase: Service, enrollment: EnrollmentRow, step: StepRow, totalSteps: number): Promise<boolean> {
  const nextStep = enrollment.current_step + 1
  if (nextStep > totalSteps) {
    await supabase
      .from('sequence_enrollments')
      .update({ current_step: nextStep, status: 'completed', next_send_at: null, updated_at: new Date().toISOString() })
      .eq('id', enrollment.id)
    return true
  } else {
    await supabase
      .from('sequence_enrollments')
      .update({ current_step: nextStep, next_send_at: nextSendAtAfterStep(new Date(), step.delay_days), updated_at: new Date().toISOString() })
      .eq('id', enrollment.id)
    return false
  }
}

/** Phase 3 §3.1: sequence_completed trigger (workflows enrol/notify; never send). */
async function emitSequenceCompleted(supabase: Service, enrollment: EnrollmentRow, sequence: SequenceRow) {
  if (!sequence.workspace_id) return
  await emitWorkflowEvent(supabase, {
    trigger: 'sequence_completed',
    workspaceId: sequence.workspace_id,
    userId: enrollment.user_id,
    leadId: enrollment.lead_id,
    enrollmentId: enrollment.id,
    sequenceId: enrollment.sequence_id,
  })
}

async function sendEmailStep(
  supabase: Service,
  enrollment: EnrollmentRow,
  step: StepRow,
  sequence: SequenceRow,
  variant: 'A' | 'B',
) : Promise<'sent' | 'skipped' | 'bounced' | 'failed' | 'blocked'> {
  const { data: preference } = await supabase
    .from('contact_preferences')
    .select('email_status')
    .eq('lead_id', enrollment.lead_id)
    .maybeSingle()
  if (['bounced', 'unsubscribed'].includes(preference?.email_status ?? '')) {
    await supabase
      .from('sequence_enrollments')
      .update({ status: preference?.email_status === 'unsubscribed' ? 'unsubscribed' : 'bounced', next_send_at: null, updated_at: new Date().toISOString() })
      .eq('id', enrollment.id)
    return 'bounced'
  }
  // Enrolments key by leads.id; contact_enrichment.lead_id is the
  // saved_leads row id. Resolve it (user-scoped) before reading the
  // contact. No saved row means no contact: the existing no-email skip
  // below applies, and task/call steps still reach the prospect.
  const savedLeadRowId = await resolveSavedLeadRowId(supabase, enrollment.user_id, enrollment.lead_id).catch(() => null)
  const { data: contact } = savedLeadRowId
    ? await supabase
      .from('contact_enrichment')
      .select('email, email_verified, contact_name')
      .eq('lead_id', savedLeadRowId)
      .eq('user_id', enrollment.user_id)
      .maybeSingle()
    : { data: null }
  const { data: lead } = await supabase
    .from('leads')
    .select('company, phone, website')
    .eq('id', enrollment.lead_id)
    .maybeSingle()
  const email = contact?.email ?? null
  if (!email) {
    // No email on file: skip the email step, keep the enrollment moving so
    // task and call steps still reach this prospect (plan §3.1).
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: 'email', reason: 'no email on file' })
    return 'skipped'
  }
  if (!contact?.email_verified) {
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: 'email', reason: 'email not verified' })
    return 'skipped'
  }
  // Duplicate-outreach protection at send time too: another workspace
  // may have contacted this business since enrolment, or it opted out.
  const [decision] = await checkOutreachProtection(supabase, {
    leadIds: [enrollment.lead_id],
    workspaceId: sequence.workspace_id,
    sequenceId: enrollment.sequence_id,
    confirmDuplicates: true,
  }).catch(() => [{ allowed: false, message: 'Outreach protection check unavailable — send blocked.' }])
  if (decision && !decision.allowed) {
    await recordEvent(supabase, enrollment, 'skipped', variant, {
      step: enrollment.current_step, channel: 'email',
      reason: 'duplicate_outreach_protection', message: decision.message,
    })
    await supabase.from('sequence_enrollments')
      .update({ status: 'paused', next_send_at: null, updated_at: new Date().toISOString() })
      .eq('id', enrollment.id)
    return 'blocked'
  }
  const workspaceId = sequence.workspace_id
  if (!workspaceId) {
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: 'email', reason: 'sequence has no workspace', failure: true })
    return 'failed'
  }
  const { data: smtp } = await supabase
    .from('workspace_smtp_settings')
    .select('host, port, username, password_encrypted, encryption, from_name, from_email')
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!smtp) {
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: 'email', reason: 'workspace SMTP settings missing', failure: true })
    return 'failed'
  }

  const gate = await authorizeEmailSend(supabase, { workspaceId, recipients: [email], leadId: enrollment.lead_id, phone: lead?.phone ?? null, channel: 'sequence' })
  if (!gate.allowed) {
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: 'email', reason: gate.code === 'suppressed' ? 'suppressed' : 'send_gate_blocked', message: gate.error, failure: gate.code !== 'suppressed' })
    if (gate.code === 'suppressed') {
      await supabase.from('sequence_enrollments').update({ status: 'unsubscribed', next_send_at: null, updated_at: new Date().toISOString() }).eq('id', enrollment.id)
      return 'bounced'
    }
    return 'blocked'
  }

  let subject = step.subject ?? ''
  let body = step.body ?? ''
  if (step.template_id) {
    const { data: template } = await supabase
      .from('sequence_templates')
      .select('subject, body')
      .eq('id', step.template_id)
      .maybeSingle()
    if (template) {
      subject = template.subject ?? subject
      body = template.body ?? body
    }
  }
  if (variant === 'B') {
    if (step.variant_b_subject) subject = step.variant_b_subject
    if (step.variant_b_body) body = step.variant_b_body
  }
  const variables = {
    businessName: lead?.company ?? null,
    contactName: contact?.contact_name ?? null,
    senderName: smtp.from_name ?? null,
  }
  subject = substituteTemplateVariables(subject, variables)
  body = substituteTemplateVariables(body, variables)

  try {
    const transport = nodemailer.createTransport({
      host: smtp.host,
      port: smtp.port,
      secure: smtp.encryption === 'ssl',
      requireTLS: smtp.encryption === 'starttls',
      auth: { user: smtp.username, pass: decryptSmtpPassword(smtp.password_encrypted) },
    })
    await transport.sendMail({
      from: `${smtp.from_name} <${smtp.from_email}>`,
      to: email,
      subject,
      text: emailBody(body, enrollment.lead_id),
      headers: emailHeaders(enrollment.lead_id),
    })
    await supabase.from('email_events').insert({
      user_id: enrollment.user_id,
      lead_id: enrollment.lead_id,
      enrollment_id: enrollment.id,
      event_type: 'sent',
      recipient: email,
      metadata: { step: enrollment.current_step, channel: 'email', sequence_id: enrollment.sequence_id, variant },
    })
    await recordEvent(supabase, enrollment, 'sent', variant, { step: enrollment.current_step, channel: 'email' })
    // Timeline event: sequence sends previously wrote only
    // sequence_events/email_events, so the dashboard activity chart
    // (which reads activity_events) showed nothing on a sending day.
    await recordActivityEvent(supabase, {
      leadId: enrollment.lead_id,
      workspaceId: sequence.workspace_id,
      eventType: 'sequence_email_sent',
      summary: `Sequence email sent${lead?.company ? ` to ${lead.company}` : ''} (step ${enrollment.current_step}).`,
      actorId: enrollment.user_id,
      details: { sequence_id: enrollment.sequence_id, enrollment_id: enrollment.id, step: enrollment.current_step },
    })
    await recordOutreachClaim(supabase, {
      leadId: enrollment.lead_id, company: lead?.company ?? null, emails: [email],
      phone: lead?.phone ?? null, website: lead?.website ?? null,
      workspaceId: sequence.workspace_id, sequenceId: enrollment.sequence_id,
    }).catch(() => undefined)
    return 'sent'
  } catch (sendError) {
    console.error('[sequence] email failed', sendError)
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: 'email', reason: 'SMTP send failed', failure: true })
    return 'failed'
  }
}

async function createStepTask(
  supabase: Service,
  enrollment: EnrollmentRow,
  step: StepRow,
  sequence: SequenceRow,
  variant: 'A' | 'B',
): Promise<'sent' | 'failed'> {
  const { data: lead } = await supabase.from('leads').select('phone').eq('id', enrollment.lead_id).maybeSingle()
  const title = step.task_text ?? (step.step_type === 'call' ? 'Call this prospect' : 'Follow up with this prospect')
  const description =
    step.step_type === 'call' && lead?.phone
      ? `${title}\nPhone: ${lead.phone}`
      : title
  const { error } = await supabase.from('tasks').insert({
    lead_id: enrollment.lead_id,
    title,
    description,
    status: 'todo',
    priority: 'medium',
    // Due immediately so the task appears in the Task queue (which only
    // surfaces overdue / due-today tasks). Without due_at sequence tasks
    // existed in Tasks but never in the queue (11 Dec 2026 audit).
    due_at: new Date().toISOString(),
    task_type: step.step_type === 'call' ? 'call' : 'follow_up',
    workspace_id: sequence.workspace_id,
    created_by: enrollment.user_id,
    assigned_to: enrollment.user_id,
    metadata: { sequence_id: enrollment.sequence_id, enrollment_id: enrollment.id, step: enrollment.current_step },
  })
  if (error) {
    console.error('[sequence] task step failed', error)
    await recordEvent(supabase, enrollment, 'skipped', variant, { step: enrollment.current_step, channel: step.step_type, reason: 'task creation failed', failure: true })
    return 'failed'
  }
  await recordEvent(supabase, enrollment, 'task_created', variant, { step: enrollment.current_step, channel: step.step_type })
  // Timeline event, same summary shape as a manually created task, so
  // sequence task steps count on the dashboard activity chart.
  await recordActivityEvent(supabase, {
    leadId: enrollment.lead_id,
    workspaceId: sequence.workspace_id,
    eventType: 'task_created',
    summary: `Created task: ${title}`,
    actorId: enrollment.user_id,
    details: { sequence_id: enrollment.sequence_id, enrollment_id: enrollment.id, step: enrollment.current_step, task_type: step.step_type === 'call' ? 'call' : 'follow_up' },
  })
  return 'sent'
}

/** How many sequence emails this user has sent today (UTC day). */
export async function countSequenceEmailsSentToday(supabase: Service, userId: string): Promise<number> {
  const start = new Date()
  start.setUTCHours(0, 0, 0, 0)
  const { count, error } = await supabase
    .from('sequence_events')
    .select('id', { count: 'exact', head: true })
    .eq('user_id', userId)
    .eq('event_type', 'sent')
    .gte('created_at', start.toISOString())
  if (error) return 0
  return count ?? 0
}

export type SequenceRunResult = {
  processed: number
  sent: number
  skipped: number
  /** Steps that failed and were NOT advanced; they retry next run. */
  failed: number
  capReached: boolean
  claimedSkips: number
  outsideSendingHours: boolean
}

/**
 * Process due sequence steps. `scope.sequenceId` limits the run to one
 * sequence (manual send); without it, all due steps for all active
 * sequences are processed. Never throws on a per-enrollment failure.
 * Designed skips (no email, unverified email) advance the enrollment;
 * infrastructure failures do not — they are counted in `failed`,
 * recorded as failure events, and retried on the next run.
 */
export async function processDueSequenceSteps(
  supabase: Service,
  scope: { sequenceId?: string; userId?: string } = {},
): Promise<SequenceRunResult> {
  const now = new Date()
  if (!isInsideSendingHours(now)) {
    return { processed: 0, sent: 0, skipped: 0, failed: 0, capReached: false, claimedSkips: 0, outsideSendingHours: true }
  }
  let query = supabase
    .from('sequence_enrollments')
    .select('id, sequence_id, lead_id, user_id, status, current_step, next_send_at')
    .eq('status', 'active')
    .lte('next_send_at', now.toISOString())
    .limit(100)
  if (scope.sequenceId) query = query.eq('sequence_id', scope.sequenceId)
  if (scope.userId) query = query.eq('user_id', scope.userId)
  const { data: enrollments, error } = await query
  if (error) throw new Error(error.message)

  const result: SequenceRunResult = { processed: enrollments?.length ?? 0, sent: 0, skipped: 0, failed: 0, capReached: false, claimedSkips: 0, outsideSendingHours: false }

  for (const enrollment of (enrollments ?? []) as EnrollmentRow[]) {
    const claim = await claimEnrollment(supabase, 'sequence_enrollments', enrollment.id)
    if (!claim.claimed) { result.claimedSkips++; continue }
    try {
    const { data: sequence } = await supabase
      .from('sequences')
      .select('id, status, workspace_id, user_id')
      .eq('id', enrollment.sequence_id)
      .maybeSingle()
    if (!sequence || (sequence as SequenceRow).status !== 'active') continue
    const { data: steps } = await supabase
      .from('sequence_steps')
      .select('id, step_order, step_type, delay_days, subject, body, task_text, template_id, variant_b_subject, variant_b_body')
      .eq('sequence_id', enrollment.sequence_id)
      .order('step_order', { ascending: true })
    const ordered = (steps ?? []) as StepRow[]
    const step = ordered.find((candidate) => candidate.step_order === enrollment.current_step)
    if (!step) {
      await supabase
        .from('sequence_enrollments')
        .update({ status: 'completed', next_send_at: null, updated_at: new Date().toISOString() })
        .eq('id', enrollment.id)
      await emitSequenceCompleted(supabase, enrollment, sequence as SequenceRow)
      continue
    }
    const variant = assignVariant(enrollment.id)
    if (step.step_type === 'email') {
      const outcome = await sendEmailStep(supabase, enrollment, step, sequence as SequenceRow, variant)
      if (outcome === 'sent') {
        result.sent++
        if (await advanceEnrollment(supabase, enrollment, step, ordered.length)) await emitSequenceCompleted(supabase, enrollment, sequence as SequenceRow)
      } else if (outcome === 'skipped') {
        result.skipped++
        if (await advanceEnrollment(supabase, enrollment, step, ordered.length)) await emitSequenceCompleted(supabase, enrollment, sequence as SequenceRow)
      } else if (outcome === 'failed') {
        // Do not advance: the step stays due and retries next run.
        result.failed++
      } else if (outcome === 'blocked') {
        // Send-gate quota/unavailable or duplicate protection: never
        // advances; quota retries next run, protection already paused.
        result.capReached = true
        result.skipped++
      }
      // 'bounced' marks the enrollment itself; nothing further to advance.
    } else {
      const outcome = await createStepTask(supabase, enrollment, step, sequence as SequenceRow, variant)
      if (outcome === 'sent') {
        result.sent++
        if (await advanceEnrollment(supabase, enrollment, step, ordered.length)) await emitSequenceCompleted(supabase, enrollment, sequence as SequenceRow)
      } else {
        // Task creation failed: do not advance, retry next run.
        result.failed++
      }
    }
    } finally {
      await releaseEnrollmentClaim(supabase, 'sequence_enrollments', enrollment.id, claim.token)
    }
  }
  return result
}

/** Enrolment's first send time: now plus step 1's delay. */
export function enrolmentFirstSendAt(firstStepDelayDays: number): string {
  return firstSendAt(new Date(), firstStepDelayDays)
}
