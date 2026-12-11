import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'

/** Display name / email are not freely editable (Wilson, 11 Dec 2026):
 *  changes go as a request to admin, visible in Admin > Requests. */
export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json().catch(() => ({}))
  const requestedName = String(body.displayName ?? '').trim()
  const requestedEmail = String(body.email ?? '').trim().toLowerCase()
  if (!requestedName && !requestedEmail) return NextResponse.json({ error: 'Tell us what you would like changed.' }, { status: 400 })
  const service = createServiceClient()
  const { error } = await service.from('sales_inquiries').insert({
    name: requestedName || user.email || 'Account holder',
    email: user.email ?? requestedEmail,
    company: 'Account change request',
    message: `[Account change request] User ${user.email} requests: ${requestedName ? `display name -> "${requestedName}"` : ''} ${requestedEmail ? `email -> "${requestedEmail}"` : ''}`.trim(),
  })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await recordAuditEvent(service, { actorId: user.id, eventType: 'account_change_requested', metadata: { requestedName, requestedEmail } })
  return NextResponse.json({ ok: true, message: 'Request sent to the admin team. Your current name/email stay active until approved.' })
}
