import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'

const MEETING_STATUSES = ['confirmed', 'completed', 'cancelled']

export async function GET() {
  const auth = await requireAdminApi('requests')
  if ('error' in auth) return auth.error
  const [meetings, inquiries, formSubmissions] = await Promise.all([
    auth.service.from('meeting_requests').select('id, starts_at, duration_minutes, meeting_type, name, email, phone, company, notes, caller_timezone, status, source, email_status, created_at').order('starts_at', { ascending: false }).limit(200),
    auth.service.from('sales_inquiries').select('id, name, email, company, phone, team_size, plan_interest, message, email_status, email_error, created_at').order('created_at', { ascending: false }).limit(200),
    auth.service.from('form_submissions').select('*').order('created_at', { ascending: false }).limit(200),
  ])
  return NextResponse.json({ meetings: meetings.data ?? [], inquiries: inquiries.data ?? [], formSubmissions: formSubmissions.data ?? [] })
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
