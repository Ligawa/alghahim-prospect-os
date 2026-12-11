import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'
import {
  CONSENT_TEXT,
  FORM_COLUMNS,
  parseFormFields,
  validateFormInput,
  type FormRow,
} from '@/lib/forms'

/**
 * Admin side of §3.3: form builder CRUD + submissions list. Forms ship
 * switched OFF (§9 Q11): a new form is always created with
 * enabled=false; switching one on is a separate, deliberate PATCH by
 * the owner once the compliance items are settled. The public page is
 * /f/<slug> with its API at /api/forms/<slug>.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function setupError(error: { code?: string }) {
  const missing = error.code === '42P01' || error.code === 'PGRST205'
  return NextResponse.json({
    error: missing
      ? 'Forms are not set up yet. Apply the Phase 3 migration (202612110002), then reload.'
      : 'Forms could not be saved. Please try again.',
  }, { status: missing ? 503 : 500 })
}

async function authorize(workspaceId: string) {
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return { response: auth.response } as const
  const moduleError = await crmWorkspaceError(auth.service, workspaceId)
  if (moduleError) return { response: moduleError } as const
  return { auth } as const
}

function shapeForm(row: Record<string, unknown>): FormRow {
  return { ...(row as unknown as FormRow), fields: parseFormFields(row.fields) }
}

function formValues(body: Record<string, unknown>) {
  return {
    name: String(body.name).trim(),
    slug: String(body.slug),
    fields: parseFormFields(body.fields),
    headline: typeof body.headline === 'string' && body.headline.trim() ? body.headline.trim().slice(0, 200) : null,
    description: typeof body.description === 'string' && body.description.trim() ? body.description.trim().slice(0, 2000) : null,
    thank_you_text: typeof body.thankYouText === 'string' && body.thankYouText.trim()
      ? body.thankYouText.trim().slice(0, 1000)
      : 'Thank you. We will be in touch.',
    notification_email: typeof body.notificationEmail === 'string' && body.notificationEmail.trim()
      ? body.notificationEmail.trim().toLowerCase()
      : null,
    consent_text: CONSENT_TEXT,
    updated_at: new Date().toISOString(),
  }
}

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')?.trim() ?? ''
  const formId = params.get('formId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service } = authorized.auth

  const { data: forms, error } = await service
    .from('forms')
    .select(FORM_COLUMNS)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: false })
    .limit(100)
  if (error) return setupError(error)
  const shaped = (forms ?? []).map((row) => shapeForm(row as Record<string, unknown>))

  let submissions: unknown[] = []
  if (formId && shaped.some((form) => form.id === formId)) {
    const { data, error: submissionsError } = await service
      .from('form_submissions')
      .select('id, form_id, values, visitor_email, source_url, prospect_lead_id, created_at')
      .eq('workspace_id', workspaceId)
      .eq('form_id', formId)
      .order('created_at', { ascending: false })
      .limit(200)
    if (submissionsError) return setupError(submissionsError)
    submissions = data ?? []
  }
  return NextResponse.json({ forms: shaped, submissions })
}

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Form details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service, user } = authorized.auth

  const validationError = validateFormInput(body)
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

  const { data: slugOwner, error: slugError } = await service
    .from('forms')
    .select('id')
    .eq('slug', String(body.slug))
    .maybeSingle()
  if (slugError) return setupError(slugError)
  if (slugOwner) return NextResponse.json({ error: 'That public link is already taken. Choose another.' }, { status: 409 })

  const { data, error } = await service
    .from('forms')
    .insert({
      workspace_id: workspaceId,
      owner_id: user.id,
      ...formValues(body),
      // Ship switched off (§9 Q11), whatever the client sent.
      enabled: false,
    })
    .select(FORM_COLUMNS)
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ form: shapeForm(data as Record<string, unknown>) }, { status: 201 })
}

export async function PATCH(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Form details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const formId = typeof body.formId === 'string' ? body.formId.trim() : ''
  if (!workspaceId || !formId) return NextResponse.json({ error: 'Workspace and form ids are required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service } = authorized.auth

  const { data: existing, error: existingError } = await service
    .from('forms')
    .select(FORM_COLUMNS)
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .maybeSingle()
  if (existingError) return setupError(existingError)
  if (!existing) return NextResponse.json({ error: 'Form not found in this workspace.' }, { status: 404 })

  // A pure enable/disable toggle needs no full form payload.
  const isToggleOnly = typeof body.enabled === 'boolean' && body.name === undefined
  let values: Record<string, unknown> = {}
  if (!isToggleOnly) {
    const validationError = validateFormInput(body)
    if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })
    if (String(body.slug) !== existing.slug) {
      const { data: slugOwner, error: slugError } = await service
        .from('forms')
        .select('id')
        .eq('slug', String(body.slug))
        .maybeSingle()
      if (slugError) return setupError(slugError)
      if (slugOwner) return NextResponse.json({ error: 'That public link is already taken. Choose another.' }, { status: 409 })
    }
    values = formValues(body)
  }
  if (typeof body.enabled === 'boolean') values.enabled = body.enabled
  values.updated_at = new Date().toISOString()

  const { data, error } = await service
    .from('forms')
    .update(values)
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .select(FORM_COLUMNS)
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ form: shapeForm(data as Record<string, unknown>) })
}

export async function DELETE(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Form details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const formId = typeof body.formId === 'string' ? body.formId.trim() : ''
  if (!workspaceId || !formId) return NextResponse.json({ error: 'Workspace and form ids are required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response

  const { data, error } = await authorized.auth.service
    .from('forms')
    .delete()
    .eq('workspace_id', workspaceId)
    .eq('id', formId)
    .select('id')
    .maybeSingle()
  if (error) return setupError(error)
  if (!data) return NextResponse.json({ error: 'Form not found in this workspace.' }, { status: 404 })
  return NextResponse.json({ deleted: true })
}
