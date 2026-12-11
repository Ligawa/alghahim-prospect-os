/**
 * Pure helpers for Phase 2 sequences (plan §3.1).
 * Kept free of framework/DB imports so they are unit-testable, in the same
 * style as lib/lists.ts.
 *
 * A sequence is a named list of steps (email / task / call). Each step has a
 * delay in days after the previous step (after enrolment, for step 1).
 * Enrolling the same prospect twice in one sequence is blocked; enrolling a
 * prospect with no email skips the email steps and keeps the task/call steps.
 * Reply detection is NOT built in Phase 2 (plan §9 question 3, unanswered):
 * the pause flag and manual pause/resume controls ship instead.
 *
 * Sending rules (plan §3.1, built on the plan's own defaults):
 * - Sending hours: weekdays 08:00–17:00 EAT. Nothing sends outside them.
 * - Daily cap: 50 sequence emails a day per user (plan §9 question 5
 *   suggestion). Wilson confirms or changes it at review.
 */

export const SEQUENCE_NAME_MAX_LENGTH = 100
export const DAILY_SEQUENCE_EMAIL_CAP = 50
export const SEQUENCE_STEP_TYPES = ['email', 'task', 'call'] as const
export type SequenceStepType = (typeof SEQUENCE_STEP_TYPES)[number]
export const ENROLLMENT_STATUSES = ['active', 'paused', 'completed', 'replied', 'unsubscribed', 'bounced'] as const

export type SequenceStepInput = {
  stepType: SequenceStepType
  delayDays?: number
  subject?: string | null
  body?: string | null
  taskText?: string | null
  templateId?: string | null
  variantBSubject?: string | null
  variantBBody?: string | null
}

export function validateSequenceName(name: unknown): string | null {
  if (typeof name !== 'string') return 'A name is required.'
  const trimmed = name.trim()
  if (trimmed.length < 1) return 'A name is required.'
  if (trimmed.length > SEQUENCE_NAME_MAX_LENGTH) return `Keep the name to ${SEQUENCE_NAME_MAX_LENGTH} characters or fewer.`
  return null
}

export function normalizeSequenceName(name: string): string {
  return name.trim()
}

/** Validate one step. Returns an error message, or null when valid. */
export function validateStep(step: SequenceStepInput, index: number): string | null {
  const label = `Step ${index + 1}`
  if (!SEQUENCE_STEP_TYPES.includes(step.stepType)) return `${label}: choose email, task or call.`
  if (step.delayDays !== undefined && (!Number.isInteger(step.delayDays) || step.delayDays < 0)) {
    return `${label}: delay must be a whole number of days, zero or more.`
  }
  if (step.stepType === 'email') {
    if (!step.templateId && !(step.subject ?? '').trim()) return `${label}: an email step needs a subject (or a template).`
    if (!step.templateId && !(step.body ?? '').trim()) return `${label}: an email step needs a body (or a template).`
  }
  if ((step.stepType === 'task' || step.stepType === 'call') && !(step.taskText ?? '').trim()) {
    return `${label}: a ${step.stepType} step needs the task text.`
  }
  return null
}

/** Validate a whole step list: at least one step, each step valid, orders 1..n. */
export function validateSteps(steps: SequenceStepInput[]): string | null {
  if (!Array.isArray(steps) || steps.length === 0) return 'Add at least one step.'
  for (let i = 0; i < steps.length; i++) {
    const error = validateStep(steps[i], i)
    if (error) return error
  }
  return null
}

/** Is `date` inside the sending window (weekdays 08:00–17:00 EAT)? */
export function isInsideSendingHours(date: Date): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Nairobi',
    weekday: 'short',
    hour: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(date)
  const weekday = parts.find((part) => part.type === 'weekday')?.value ?? ''
  const hour = Number(parts.find((part) => part.type === 'hour')?.value ?? -1)
  if (weekday === 'Sat' || weekday === 'Sun') return false
  return hour >= 8 && hour < 17
}

/**
 * Deterministic A/B assignment (plan §3.1, default split 50/50): the same
 * enrollment always gets the same variant, so a prospect never flips
 * between A and B mid-sequence. No automatic winner selection in Phase 2.
 */
export function assignVariant(enrollmentId: string): 'A' | 'B' {
  let hash = 0
  for (let i = 0; i < enrollmentId.length; i++) {
    hash = (hash * 31 + enrollmentId.charCodeAt(i)) >>> 0
  }
  return hash % 2 === 0 ? 'A' : 'B'
}

/** Template variables (plan §3.1): business name / contact name / sender name. */
export function substituteTemplateVariables(
  text: string,
  variables: { businessName?: string | null; contactName?: string | null; senderName?: string | null },
): string {
  return text
    .replaceAll('{{business_name}}', variables.businessName ?? '')
    .replaceAll('{{contact_name}}', variables.contactName ?? '')
    .replaceAll('{{sender_name}}', variables.senderName ?? '')
}

/**
 * Next send time after a step runs: now plus that step's delay in days.
 * A step's delay is the wait after it before the next step sends.
 */
export function nextSendAtAfterStep(now: Date, delayDays: number): string {
  return new Date(now.getTime() + Math.max(0, delayDays) * 86400000).toISOString()
}

/** First send time at enrolment: now plus step 1's delay. */
export function firstSendAt(now: Date, firstStepDelayDays: number): string {
  return new Date(now.getTime() + Math.max(0, firstStepDelayDays) * 86400000).toISOString()
}

/** Enrolling a prospect already enrolled in this sequence is a no-op. */
export function isAlreadyEnrolled(enrolledLeadIds: string[], leadId: string): boolean {
  return enrolledLeadIds.includes(leadId)
}

/** Split an enrolment request into new enrolments and already-enrolled skips. */
export function splitEnrolments(enrolledLeadIds: string[], requestedLeadIds: string[]): { toEnrol: string[]; alreadyEnrolled: string[] } {
  const seen = new Set<string>()
  const toEnrol: string[] = []
  const alreadyEnrolled: string[] = []
  for (const leadId of requestedLeadIds) {
    if (seen.has(leadId)) continue
    seen.add(leadId)
    if (isAlreadyEnrolled(enrolledLeadIds, leadId)) alreadyEnrolled.push(leadId)
    else toEnrol.push(leadId)
  }
  return { toEnrol, alreadyEnrolled }
}
