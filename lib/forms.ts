/**
 * Forms and the one hosted landing-page template (Phase 3 plan §3.3).
 *
 * Rules that are enforced here, not just in the UI:
 * - Field types are short text, email, phone, long text and single
 *   select. No file uploads in Phase 3 (§10).
 * - Name + email are mandatory fields (§9 Q5): a form cannot be saved
 *   without a required `name` field and a required `email` field.
 * - The consent checkbox is mandatory with the exact wording
 *   "I agree to be contacted about this enquiry" — a form cannot be
 *   saved without it, and a submission without consent is refused.
 * - Forms ship switched OFF (§9 Q11): `enabled` defaults to false in
 *   the migration and the public route respects the flag.
 * - Spam protection: a honeypot field plus the max-4-per-hour rate
 *   limit pattern from the meetings route (lib/public-rate-limit.ts).
 *
 * Submissions create or link a prospect by exact email first (Phase 1
 * dedupe, lib/prospect-linking.ts), labelled with source and date, and
 * fire the `form_submitted` workflow trigger (lib/workflows.ts).
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { recordActivityEvent } from '@/lib/activity-events'
import { emitFormSubmitted } from '@/lib/workflows'
import { linkOrCreateProspect, normaliseEmail } from '@/lib/prospect-linking'
import { todayInNairobi } from '@/lib/meetings'

export const CONSENT_TEXT = 'I agree to be contacted about this enquiry'
export const HONEYPOT_FIELD = 'company_website'
export const MAX_FORM_FIELDS = 30

export const FORM_FIELD_TYPES = ['short_text', 'email', 'phone', 'long_text', 'single_select'] as const
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number]

export const FORM_FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  short_text: 'Short text',
  email: 'Email',
  phone: 'Phone',
  long_text: 'Long text',
  single_select: 'Single select',
}

export type FormField = {
  key: string
  label: string
  type: FormFieldType
  required: boolean
  options?: string[]
}

export type FormRow = {
  id: string
  workspace_id: string
  owner_id: string
  name: string
  slug: string
  fields: FormField[]
  headline: string | null
  description: string | null
  thank_you_text: string
  notification_email: string | null
  consent_text: string
  enabled: boolean
  created_at?: string
  updated_at?: string
}

export const FORM_COLUMNS =
  'id, workspace_id, owner_id, name, slug, fields, headline, description, thank_you_text, notification_email, consent_text, enabled, created_at, updated_at'

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/
const KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function slugifyFormName(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '')
  return slug.length >= 3 ? slug : `${slug}-form`.replace(/^-+/, 'form-')
}

export function fieldKeyFromLabel(label: string, taken: Set<string>): string {
  let base = label.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40)
  if (!base || !/^[a-z]/.test(base)) base = `field_${base}`.slice(0, 40)
  let key = base
  let suffix = 2
  while (taken.has(key)) key = `${base}_${suffix++}`.slice(0, 40)
  return key
}

export function defaultFormFields(): FormField[] {
  return [
    { key: 'name', label: 'Your name', type: 'short_text', required: true },
    { key: 'email', label: 'Email address', type: 'email', required: true },
    { key: 'phone', label: 'Phone number', type: 'phone', required: false },
    { key: 'message', label: 'How can we help?', type: 'long_text', required: false },
  ]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Coerce stored/user JSON into safe fields; invalid entries drop. */
export function parseFormFields(value: unknown): FormField[] {
  if (!Array.isArray(value)) return []
  const fields: FormField[] = []
  for (const raw of value.slice(0, MAX_FORM_FIELDS)) {
    if (!isRecord(raw)) continue
    const key = typeof raw.key === 'string' ? raw.key : ''
    const label = typeof raw.label === 'string' ? raw.label.trim().slice(0, 120) : ''
    const type = raw.type as FormFieldType
    if (!KEY_PATTERN.test(key) || !label || !(FORM_FIELD_TYPES as readonly string[]).includes(type)) continue
    const options = type === 'single_select' && Array.isArray(raw.options)
      ? [...new Set(raw.options.filter((option): option is string => typeof option === 'string').map((option) => option.trim().slice(0, 120)).filter(Boolean))].slice(0, 30)
      : undefined
    fields.push({ key, label, type, required: raw.required === true, ...(options ? { options } : {}) })
  }
  return fields
}

export type FormInput = {
  name?: unknown
  slug?: unknown
  fields?: unknown
  headline?: unknown
  description?: unknown
  thankYouText?: unknown
  notificationEmail?: unknown
  consentText?: unknown
  /** Builder checkbox state; must be true to save. */
  consentEnabled?: unknown
}

export function validateFormInput(input: FormInput): string | null {
  if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 120) {
    return 'Give the form a name (up to 120 characters).'
  }
  if (typeof input.slug !== 'string' || !SLUG_PATTERN.test(input.slug)) {
    return 'The public link must be 3–64 lowercase letters, numbers or hyphens, starting and ending with a letter or number.'
  }
  // Mandatory consent: exact wording, and the builder must keep it on.
  if (input.consentEnabled === false || input.consentText !== CONSENT_TEXT) {
    return `Every form must carry the consent checkbox: "${CONSENT_TEXT}". A form cannot be saved without it.`
  }
  const fields = parseFormFields(input.fields)
  if (!fields.length) return 'Add at least the name and email fields.'
  if (Array.isArray(input.fields) && input.fields.length > MAX_FORM_FIELDS) {
    return `A form can have at most ${MAX_FORM_FIELDS} fields.`
  }
  const keys = fields.map((field) => field.key)
  if (new Set(keys).size !== keys.length) return 'Field keys must be unique.'
  const nameField = fields.find((field) => field.key === 'name')
  if (!nameField || !nameField.required) return 'The name field is mandatory and must stay required.'
  const emailField = fields.find((field) => field.key === 'email')
  if (!emailField || emailField.type !== 'email' || !emailField.required) {
    return 'The email field is mandatory, must be an email field, and must stay required.'
  }
  for (const field of fields) {
    if (field.type === 'single_select' && !(field.options && field.options.length >= 2)) {
      return `"${field.label}" is a single-select field and needs at least two options.`
    }
  }
  if (typeof input.thankYouText === 'string' && input.thankYouText.length > 1000) {
    return 'Thank-you text is too long (1,000 characters maximum).'
  }
  if (input.notificationEmail !== undefined && input.notificationEmail !== null && input.notificationEmail !== '') {
    if (typeof input.notificationEmail !== 'string' || !EMAIL_PATTERN.test(input.notificationEmail.trim())) {
      return 'The notification email address does not look valid.'
    }
  }
  return null
}

/** A filled honeypot means a bot: the route answers as if it worked. */
export function isHoneypotFilled(body: Record<string, unknown>): boolean {
  const value = body[HONEYPOT_FIELD]
  return typeof value === 'string' && value.trim() !== ''
}

export type SubmissionResult =
  | { ok: true; values: Record<string, string>; name: string; email: string; phone: string | null; company: string | null }
  | { ok: false; error: string }

/**
 * Validate a public submission against the form definition: consent
 * must be given, required fields present, email/phone/select values
 * sane, unknown keys stripped, lengths capped.
 */
export function validateSubmission(
  form: Pick<FormRow, 'fields'>,
  body: Record<string, unknown>,
): SubmissionResult {
  if (body.consent !== true) {
    return { ok: false, error: `Please tick "${CONSENT_TEXT}" so we may contact you about this enquiry.` }
  }
  const rawValues = isRecord(body.values) ? body.values : {}
  const values: Record<string, string> = {}
  for (const field of form.fields) {
    const raw = rawValues[field.key]
    const value = typeof raw === 'string' ? raw.trim().slice(0, field.type === 'long_text' ? 4000 : 500) : ''
    if (field.required && !value) return { ok: false, error: `"${field.label}" is required.` }
    if (value && field.type === 'email' && !EMAIL_PATTERN.test(value)) {
      return { ok: false, error: `"${field.label}" does not look like a valid email address.` }
    }
    if (value && field.type === 'phone' && value.replace(/[\s()+-]/g, '').length < 7) {
      return { ok: false, error: `"${field.label}" does not look like a valid phone number.` }
    }
    if (value && field.type === 'single_select' && !(field.options ?? []).includes(value)) {
      return { ok: false, error: `Choose one of the options for "${field.label}".` }
    }
    if (value) values[field.key] = field.key === 'email' ? normaliseEmail(value) : value
  }
  const name = values.name ?? ''
  const email = values.email ?? ''
  if (!name || !email) return { ok: false, error: 'Name and email are required.' }
  const phoneField = form.fields.find((field) => field.type === 'phone')
  const companyField = form.fields.find((field) => field.key === 'company')
  return {
    ok: true,
    values,
    name,
    email,
    phone: phoneField ? values[phoneField.key] ?? null : null,
    company: companyField ? values[companyField.key] ?? null : null,
  }
}

/**
 * Record a validated submission: insert it, create/link the prospect by
 * exact email (source + date labelled), write the timeline event, and
 * fire the form_submitted workflow trigger. Notification email is the
 * route's job (it owns the sender identity); this returns everything it
 * needs. A prospect-linking failure never loses the submission.
 */
export async function recordSubmission(
  service: SupabaseClient,
  form: FormRow,
  submission: Extract<SubmissionResult, { ok: true }>,
  sourceUrl: string | null,
): Promise<{ submissionId: string; prospectLeadId: string | null; prospectCreated: boolean }> {
  const { data, error } = await service
    .from('form_submissions')
    .insert({
      form_id: form.id,
      workspace_id: form.workspace_id,
      values: { ...submission.values, consent: CONSENT_TEXT },
      visitor_email: submission.email,
      source_url: sourceUrl,
    })
    .select('id')
    .single()
  if (error || !data) throw error ?? new Error('Submission could not be saved.')
  const submissionId = data.id as string

  let prospectLeadId: string | null = null
  let prospectCreated = false
  try {
    const linked = await linkOrCreateProspect(service, {
      ownerId: form.owner_id,
      name: submission.name,
      email: submission.email,
      phone: submission.phone,
      company: submission.company,
      source: 'form',
      sourceLabel: `Form "${form.name}" submitted ${todayInNairobi()}`,
    })
    prospectLeadId = linked.leadId
    prospectCreated = linked.created
    await service.from('form_submissions').update({ prospect_lead_id: prospectLeadId }).eq('id', submissionId)
    await recordActivityEvent(service, {
      leadId: prospectLeadId,
      workspaceId: form.workspace_id,
      eventType: 'form_submitted',
      summary: `Submitted form "${form.name}" on ${todayInNairobi()} (self-reported, consent given).`,
      actorId: form.owner_id,
      details: { form_id: form.id, submission_id: submissionId, source: 'form' },
    })
  } catch (reason) {
    console.error('[forms] prospect linking failed', reason)
  }

  // Workflow trigger (§3.1 hook): rules may create a task / enrol in a
  // sequence; they never email the prospect directly. Never throws.
  await emitFormSubmitted(service, {
    workspaceId: form.workspace_id,
    userId: form.owner_id,
    leadId: prospectLeadId,
    facts: {
      has_email: true,
      has_phone: Boolean(submission.phone),
      company: submission.company ?? submission.name,
    },
  })

  return { submissionId, prospectLeadId, prospectCreated }
}
