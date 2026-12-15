import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword, encryptSmtpPassword } from '@/lib/smtp-crypto'
import { recordAuditEvent } from '@/lib/audit'
import { authorizeEmailSend } from '@/lib/email-send-gate'
import { assertPublicHost } from '@/lib/ssrf'

async function authorize(workspaceId: string) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  const role = String(membership?.role ?? '').trim().toLowerCase()
  if (!membership || !['owner', 'admin', 'workspace_owner', 'workspace_admin'].includes(role)) return { response: NextResponse.json({ error: 'Only the Workspace Owner/Admin can manage SMTP settings.' }, { status: 403 }) }
  return { user, service }
}

export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if ('response' in auth) return auth.response
  const { data } = await auth.service.from('workspace_smtp_settings').select('workspace_id, host, port, username, encryption, from_name, from_email, updated_at').eq('workspace_id', id).maybeSingle()
  return NextResponse.json({ settings: data })
}

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if ('response' in auth) return auth.response
  const body = await request.json()
  const host = String(body.host ?? '').trim(); const port = Number(body.port ?? 587); const username = String(body.username ?? '').trim(); const password = String(body.password ?? ''); const encryption = String(body.encryption ?? 'starttls'); const fromName = String(body.fromName ?? '').trim(); const fromEmail = String(body.fromEmail ?? '').trim()
  if (!host || !username || !password || !fromName || !fromEmail || !Number.isInteger(port) || ![25, 465, 587, 2525].includes(port) || !['starttls', 'ssl'].includes(encryption) || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(fromEmail)) return NextResponse.json({ error: 'Complete all SMTP fields with a valid port and encryption mode.' }, { status: 400 })
  if (!(await assertPublicHost(host))) return NextResponse.json({ error: 'That SMTP host is not allowed.' }, { status: 400 })
  try {
    const transporter = nodemailer.createTransport({ host, port, secure: encryption === 'ssl', requireTLS: encryption === 'starttls', auth: { user: username, pass: password }, connectionTimeout: 10000, greetingTimeout: 10000 })
    await transporter.verify()
  } catch (verifyError) {
    console.error('[smtp] validation failed', verifyError)
    return NextResponse.json({ error: 'SMTP validation failed — settings not saved. Check the host, port and credentials.' }, { status: 400 })
  }
  const { error } = await auth.service.from('workspace_smtp_settings').upsert({ workspace_id: id, host, port, username, password_encrypted: encryptSmtpPassword(password), encryption, from_name: fromName, from_email: fromEmail, updated_by: auth.user.id, updated_at: new Date().toISOString() }, { onConflict: 'workspace_id' })
  if (error) return NextResponse.json({ error: 'SMTP settings could not be saved.' }, { status: 500 })
  await recordAuditEvent(auth.service, { workspaceId: id, actorId: auth.user.id, eventType: 'smtp_settings_updated', metadata: { host, port, username, encryption, fromEmail } })
  return NextResponse.json({ ok: true })
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const auth = await authorize(id)
  if ('response' in auth) return auth.response
  const body = await request.json(); const recipient = String(body.recipient ?? '').trim()
  if (!recipient) return NextResponse.json({ error: 'A test recipient is required.' }, { status: 400 })
  const { data: settings } = await auth.service.from('workspace_smtp_settings').select('*').eq('workspace_id', id).maybeSingle()
  if (!settings) return NextResponse.json({ error: 'Save SMTP settings before sending a test email.' }, { status: 400 })
  const gate = await authorizeEmailSend(auth.service, { workspaceId: id, recipients: [recipient], channel: 'smtp_test' })
  if (!gate.allowed) return NextResponse.json({ error: gate.error, code: gate.code }, { status: gate.status })
  try {
    const transporter = nodemailer.createTransport({ host: settings.host, port: settings.port, secure: settings.encryption === 'ssl', requireTLS: settings.encryption === 'starttls', auth: { user: settings.username, pass: decryptSmtpPassword(settings.password_encrypted) } })
    await transporter.sendMail({ from: `${settings.from_name} <${settings.from_email}>`, to: recipient, subject: 'Prospect OS SMTP test', text: `This test confirms internal email sending is configured for workspace ${id}.` })
    await recordAuditEvent(auth.service, { workspaceId: id, actorId: auth.user.id, eventType: 'smtp_test_sent', metadata: { recipient } })
    return NextResponse.json({ ok: true })
  } catch (error) { console.error('[smtp] test failed', error); return NextResponse.json({ error: 'SMTP test failed. Check the saved settings.' }, { status: 502 }) }
}
