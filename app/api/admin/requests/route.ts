import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { recordAdminAuditLog, recordAuditEvent } from '@/lib/audit'
import { validateFormSubmissionDelete } from '@/lib/admin-lifecycle'

const MEETING_STATUSES = ['confirmed', 'completed', 'cancelled']

/**
 * Admin Requests: every row is live DB data — sales_inquiries written by
 * POST /api/contact (public contact form) and account change-requests,
 * form_submissions written by public CRM forms (lib/forms recordSubmission).
 * There is no seed/demo/hardcoded row in this path. Query errors are
 * surfaced, never swallowed as an empty list.
 */
export async function GET() {
  const auth = await requireAdminApi('requests')
  if ('error' in auth) return auth.error
  const [meetings, formSubmissions] = await Promise.all([
    auth.service.from('meeting_requests').select('id, starts_at, duration_minutes, meeting_type, name, email, phone, company, notes, caller_timezone, status, source, email_status, created_at').order('starts_at', { ascending: false }).limit(200),
    auth.service.from('form_submissions').select('*').order('created_at', { ascending: false }).limit(200),
  ])
  // status/handled_* arrive with migration 202612110005; fall back so a
  // pre-migration schema still shows the real inquiries.
  let inquiries = await auth.service.from('sales_inquiries').select('id, name, email, company, phone, team_size, plan_interest, message, email_status, email_error, status, handled_by, handled_at, created_at').order('created_at', { ascending: false }).limit(200)
  if (inquiries.error && (inquiries.error.code === '42703' || inquiries.error.code === 'PGRST204')) {
    inquiries = await auth.service.from('sales_inquiries').select('id, name, email, company, phone, team_size, plan_interest, message, email_status, email_error, created_at').order('created_at', { ascending: false }).limit(200) as typeof inquiries
  }
  const errors = [meetings.error, inquiries.error, formSubmissions.error].filter(Boolean).map((error) => error!.message)
  // Enrich site form submissions with the real form/workspace names.
  const submissions = (formSubmissions.data ?? []) as Record<string, unknown>[]
  const formIds = [...new Set(submissions.map((row) => row.form_id).filter(Boolean))] as string[]
  const workspaceIds = [...new Set(submissions.map((row) => row.workspace_id).filter(Boolean))] as string[]
  const [forms, workspaces] = await Promise.all([
    formIds.length ? auth.service.from('forms').select('id, name, slug').in('id', formIds) : Promise.resolve({ data: [] as { id: string; name: string; slug: string }[] }),
    workspaceIds.length ? auth.service.from('workspaces').select('id, name').in('id', workspaceIds) : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ])
  const formById = new Map((forms.data ?? []).map((form) => [form.id, form]))
  const workspaceById = new Map((workspaces.data ?? []).map((workspace) => [workspace.id, workspace.name]))
  return NextResponse.json({
    meetings: meetings.data ?? [],
    inquiries: inquiries.data ?? [],
    formSubmissions: submissions.map((row) => ({
      ...row,
      form_name: formById.get(String(row.form_id))?.name ?? null,
      form_slug: formById.get(String(row.form_id))?.slug ?? null,
      workspace_name: workspaceById.get(String(row.workspace_id)) ?? null,
    })),
    currentUserRole: auth.role,
    errors,
  })
}

export async function PATCH(request: Request) {
  const auth = await requireAdminApi('requests')
  if ('error' in auth) return auth.error
  const body = await request.json().catch(() => ({}))
  const id = String(body.id ?? '')
  const status = String(body.status ?? '')
  if (!id || !MEETING_STATUSES.includes(status)) return NextResponse.json({ error: 'Choose a valid meeting and status.' }, { status: 400 })
  const { error } = await auth.service.from('meeting_requests').update({ status }).eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await recordAuditEvent(auth.service, { actorId: auth.user.id, eventType: 'admin_meeting_status_changed', metadata: { meetingId: id, status } })
  return NextResponse.json({ ok: true })
}

/** Owner/admin-manager only delete for sales inquiries + site form
 * submissions, with confirmation and an audit snapshot. */
export async function DELETE(request: Request) {
  const auth = await requireAdminApi('requests')
  if ('error' in auth) return auth.error
  const body = await request.json().catch(() => ({}))
  const kind = String(body.kind ?? '')
  const id = String(body.id ?? '')
  const verdict = validateFormSubmissionDelete({ role: auth.role, kind, id, confirm: body.confirm })
  if (!verdict.ok) return NextResponse.json({ error: verdict.error }, { status: verdict.status })
  const table = kind === 'inquiry' ? 'sales_inquiries' : 'form_submissions'
  const { data: existing } = await auth.service.from(table).select('*').eq('id', id).maybeSingle()
  if (!existing) return NextResponse.json({ error: 'Submission not found.' }, { status: 404 })
  const { error } = await auth.service.from(table).delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const row = existing as Record<string, unknown>
  const metadata = {
    kind,
    submissionId: id,
    name: row.name ?? (row.values as Record<string, unknown> | undefined)?.name ?? null,
    email: row.email ?? row.visitor_email ?? null,
    company: row.company ?? null,
    createdAt: row.created_at ?? null,
  }
  await recordAuditEvent(auth.service, { actorId: auth.user.id, eventType: 'admin_form_submission_deleted', metadata })
  await recordAdminAuditLog(auth.service, { actorEmail: auth.user.email ?? '', action: 'admin_form_submission_deleted', detail: `Deleted ${kind} ${id}`, metadata })
  return NextResponse.json({ ok: true, message: 'Submission deleted.' })
}
