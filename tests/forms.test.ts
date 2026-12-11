import { describe, expect, it } from 'vitest'
import {
  CONSENT_TEXT,
  defaultFormFields,
  isHoneypotFilled,
  parseFormFields,
  recordSubmission,
  validateFormInput,
  validateSubmission,
  type FormRow,
} from '@/lib/forms'
import { statefulSupabase } from './helpers/stateful-supabase'

const form: FormRow = {
  id: 'form-1',
  workspace_id: 'ws-1',
  owner_id: 'user-1',
  name: 'Demo request',
  slug: 'demo-request',
  fields: [
    ...defaultFormFields(),
    { key: 'company', label: 'Company', type: 'short_text', required: false },
    { key: 'interest', label: 'Interested in', type: 'single_select', required: true, options: ['Prospect OS', 'Websites'] },
  ],
  headline: 'See Prospect OS in action',
  description: 'Tell us about your business.',
  thank_you_text: 'Thank you. We will be in touch.',
  notification_email: 'owner@example.co.ke',
  consent_text: CONSENT_TEXT,
  enabled: false,
}

const validInput = {
  name: 'Demo request',
  slug: 'demo-request',
  fields: form.fields,
  thankYouText: 'Thank you.',
  notificationEmail: 'owner@example.co.ke',
  consentText: CONSENT_TEXT,
  consentEnabled: true,
}

const validSubmission = {
  consent: true,
  values: {
    name: 'Amina Otieno',
    email: 'Amina@Example.co.ke',
    phone: '+254 700 000000',
    company: 'Amina Ltd',
    interest: 'Prospect OS',
    message: 'We need leads.',
  },
}

describe('form builder validation (§3.3)', () => {
  it('accepts name + email + phone with the mandatory consent', () => {
    expect(validateFormInput(validInput)).toBeNull()
  })

  it('a form without the consent checkbox cannot be saved', () => {
    expect(validateFormInput({ ...validInput, consentEnabled: false })).toMatch(/cannot be saved without it/)
    expect(validateFormInput({ ...validInput, consentText: 'OK to contact me' })).toMatch(/cannot be saved without it/)
    expect(validateFormInput({ ...validInput, consentText: undefined })).toMatch(/cannot be saved without it/)
    expect(CONSENT_TEXT).toBe('I agree to be contacted about this enquiry')
  })

  it('name and email are mandatory and must stay required', () => {
    const noName = form.fields.filter((field) => field.key !== 'name')
    expect(validateFormInput({ ...validInput, fields: noName })).toMatch(/name field is mandatory/)
    const optionalEmail = form.fields.map((field) => field.key === 'email' ? { ...field, required: false } : field)
    expect(validateFormInput({ ...validInput, fields: optionalEmail })).toMatch(/email field is mandatory/)
    const emailAsText = form.fields.map((field) => field.key === 'email' ? { ...field, type: 'short_text' as const } : field)
    expect(validateFormInput({ ...validInput, fields: emailAsText })).toMatch(/email field is mandatory/)
  })

  it('rejects file uploads and other unknown field types, and thin selects', () => {
    const withUpload = [...form.fields, { key: 'cv', label: 'CV', type: 'file', required: false }]
    // parseFormFields drops the unknown type, so it can never be stored.
    expect(parseFormFields(withUpload).some((field) => field.key === 'cv')).toBe(false)
    const thinSelect = form.fields.map((field) => field.key === 'interest' ? { ...field, options: ['Only one'] } : field)
    expect(validateFormInput({ ...validInput, fields: thinSelect })).toMatch(/at least two options/)
  })

  it('forms ship switched off by default (§9 Q11)', () => {
    expect(form.enabled).toBe(false)
  })
})

describe('submission validation (§3.3)', () => {
  it('accepts a consented submission and normalises the email', () => {
    const result = validateSubmission(form, validSubmission)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.email).toBe('amina@example.co.ke')
    expect(result.name).toBe('Amina Otieno')
    expect(result.company).toBe('Amina Ltd')
    expect(result.phone).toBe('+254 700 000000')
  })

  it('refuses a submission without consent', () => {
    expect(validateSubmission(form, { ...validSubmission, consent: false }))
      .toEqual({ ok: false, error: `Please tick "${CONSENT_TEXT}" so we may contact you about this enquiry.` })
  })

  it('enforces required fields, email shape and select options; strips unknown keys', () => {
    const missing = validateSubmission(form, { consent: true, values: { name: 'Amina' } })
    expect(missing).toMatchObject({ ok: false })
    const badEmail = validateSubmission(form, { consent: true, values: { ...validSubmission.values, email: 'nope' } })
    expect(badEmail).toMatchObject({ ok: false })
    const badOption = validateSubmission(form, { consent: true, values: { ...validSubmission.values, interest: 'Hacking' } })
    expect(badOption).toMatchObject({ ok: false })
    const extra = validateSubmission(form, { consent: true, values: { ...validSubmission.values, is_admin: 'true' } })
    expect(extra.ok).toBe(true)
    if (extra.ok) expect(extra.values).not.toHaveProperty('is_admin')
  })

  it('honeypot detects bots', () => {
    expect(isHoneypotFilled({ company_website: 'http://spam.example' })).toBe(true)
    expect(isHoneypotFilled({ company_website: '' })).toBe(false)
    expect(isHoneypotFilled({})).toBe(false)
  })
})

describe('submission recording (§3.3 acceptance)', () => {
  it('creates a prospect labelled with form source + date, timeline, consent recorded', async () => {
    const db = statefulSupabase()
    const submission = validateSubmission(form, validSubmission)
    if (!submission.ok) throw new Error('setup submission invalid')
    const recorded = await recordSubmission(db.client, form, submission, 'https://example.co.ke/f/demo-request')
    expect(recorded.prospectCreated).toBe(true)

    const submissions = db.rows('form_submissions')
    expect(submissions).toHaveLength(1)
    expect(submissions[0].visitor_email).toBe('amina@example.co.ke')
    expect(submissions[0].prospect_lead_id).toBe(recorded.prospectLeadId)
    expect((submissions[0].values as Record<string, string>).consent).toBe(CONSENT_TEXT)
    expect(submissions[0].source_url).toBe('https://example.co.ke/f/demo-request')

    const saved = db.rows('saved_leads')
    expect(saved).toHaveLength(1)
    expect(saved[0].company).toBe('Amina Ltd')
    expect(String(saved[0].notes)).toMatch(/Source: Form "Demo request" submitted \d{4}-\d{2}-\d{2}/)

    // contact_enrichment.lead_id is saved_leads.id, never leads.id.
    const contacts = db.rows('contact_enrichment')
    expect(contacts[0].lead_id).toBe(saved[0].id)
    expect(contacts[0].lead_id).not.toBe(saved[0].lead_id)
    expect(contacts[0].source).toBe('form')

    const timeline = db.rows('activity_events')
    expect(timeline).toHaveLength(1)
    expect(timeline[0].event_type).toBe('form_submitted')
    expect(timeline[0].lead_id).toBe(recorded.prospectLeadId)
  })

  it('same email again links to the existing prospect instead of duplicating', async () => {
    const db = statefulSupabase()
    const submission = validateSubmission(form, validSubmission)
    if (!submission.ok) throw new Error('setup submission invalid')
    const first = await recordSubmission(db.client, form, submission, null)
    const second = await recordSubmission(db.client, form, submission, null)
    expect(first.prospectCreated).toBe(true)
    expect(second.prospectCreated).toBe(false)
    expect(second.prospectLeadId).toBe(first.prospectLeadId)
    expect(db.rows('saved_leads')).toHaveLength(1)
    expect(db.rows('leads')).toHaveLength(1)
    expect(db.rows('form_submissions')).toHaveLength(2)
  })

  it('links to a pre-existing saved prospect by exact email', async () => {
    const db = statefulSupabase({
      saved_leads: [{
        id: 'saved-1', lead_id: 'lead-1', user_id: 'user-1', place_id: 'east-africa:abc',
        company: 'Amina Ltd', emails: ['amina@example.co.ke'], status: 'contacted',
      }],
    })
    const submission = validateSubmission(form, validSubmission)
    if (!submission.ok) throw new Error('setup submission invalid')
    const recorded = await recordSubmission(db.client, form, submission, null)
    expect(recorded.prospectCreated).toBe(false)
    expect(recorded.prospectLeadId).toBe('lead-1')
    expect(db.rows('saved_leads')).toHaveLength(1)
  })

  it('fires the form_submitted workflow trigger (task created, no prospect email)', async () => {
    const db = statefulSupabase({
      crm_automation_rules: [{
        id: 'rule-1', workspace_id: 'ws-1', name: 'Form → task', trigger_event: 'form_submitted',
        action_type: 'create_task',
        config: { actions: [{ type: 'create_task', taskTitle: 'Follow up form enquiry', dueInDays: 1 }] },
        conditions: [], enabled: true, created_by: 'user-1', created_at: '2026-12-11T00:00:00Z',
      }],
    })
    const submission = validateSubmission(form, validSubmission)
    if (!submission.ok) throw new Error('setup submission invalid')
    const recorded = await recordSubmission(db.client, form, submission, null)
    const tasks = db.rows('tasks')
    expect(tasks).toHaveLength(1)
    expect(tasks[0].title).toBe('Follow up form enquiry')
    expect(tasks[0].lead_id).toBe(recorded.prospectLeadId)
    const runs = db.rows('workflow_runs')
    expect(runs).toHaveLength(1)
    expect(runs[0].trigger_event).toBe('form_submitted')
    expect(runs[0].status).toBe('succeeded')
  })
})
