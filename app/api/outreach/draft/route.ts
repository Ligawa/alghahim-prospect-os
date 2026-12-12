import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
import { recordActivityEvent } from '@/lib/activity-events'
import { authorizeEmailSend } from '@/lib/email-send-gate'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to create outreach drafts.' }, { status: 401 })
    const { leadId, subject, draftBody, model, workspaceId } = body
    if (!leadId || !subject || !draftBody) return NextResponse.json({ error: 'Lead, subject, and message are required.' }, { status: 400 })
    const { data: savedByLead } = await supabase.from('saved_leads').select('lead_id, place_id, emails, company').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle()
    const { data: savedByPlace } = savedByLead ? { data: null } : await supabase.from('saved_leads').select('lead_id, place_id, emails, company').eq('user_id', user.id).eq('place_id', leadId).maybeSingle()
    const saved = savedByLead ?? savedByPlace
    const { data: membership } = workspaceId
      ? await supabase.from('workspace_members').select('workspace_id').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
      : await supabase.from('workspace_members').select('workspace_id').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1).maybeSingle()
    if (workspaceId && !membership) return NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 })
    if (!saved) return NextResponse.json({ error: 'Save this prospect before creating a draft. Refresh the prospect list and open the saved record again.' }, { status: 403 })
    const recipient = Array.isArray(saved.emails) ? saved.emails.find((email: unknown) => typeof email === 'string' && email.includes('@')) : null
    if (!recipient) return NextResponse.json({ error: 'No prospect email address was found. Add a verified email before drafting an automated message.' }, { status: 400 })
    const { data, error } = await supabase.from('outreach_drafts').insert({ user_id: user.id, lead_id: leadId, subject, body: draftBody, ai_model: model ?? null, status: 'draft' }).select('id, subject, body, status, lead_id').single()
    if (error) throw error
    await recordActivityEvent(createServiceClient(), { leadId, workspaceId: workspaceId ?? null, eventType: 'outreach_draft_created', summary: `Created outreach draft: ${subject}`, actorId: user.id })
    const service = createServiceClient()
    const { data: smtp } = await service.from('workspace_smtp_settings').select('host, port, username, password_encrypted, encryption, from_name, from_email').eq('workspace_id', membership?.workspace_id ?? '').maybeSingle()
    if (!smtp) return NextResponse.json({ draft: data, email: { status: 'queued', message: 'Draft saved. Configure workspace SMTP to send automatically.' } })
    const gate = await authorizeEmailSend(service, { workspaceId: membership?.workspace_id, recipients: [recipient], leadId, channel: 'outreach_draft' })
    if (!gate.allowed) return NextResponse.json({ draft: data, email: { status: 'blocked', code: gate.code, message: gate.error } }, { status: gate.status })
    try {
      const transporter = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.encryption === 'ssl', requireTLS: smtp.encryption === 'starttls', auth: { user: smtp.username, pass: decryptSmtpPassword(smtp.password_encrypted) } })
      await transporter.sendMail({ from: `${smtp.from_name} <${smtp.from_email}>`, to: recipient, subject, text: draftBody })
      await supabase.from('outreach_drafts').update({ status: 'sent', sent_at: new Date().toISOString() }).eq('id', data.id)
      await recordActivityEvent(service, { leadId, workspaceId: workspaceId ?? null, eventType: 'outreach_sent', summary: `Automated outreach sent to ${recipient}`, actorId: user.id, details: { subject } })
      return NextResponse.json({ draft: { ...data, status: 'sent' }, email: { status: 'sent', recipient } })
    } catch (sendError) {
      console.error('[v0] automated outreach send failed', sendError)
      return NextResponse.json({ draft: data, email: { status: 'failed', message: sendError instanceof Error ? sendError.message : 'Email delivery failed.' } })
    }
  } catch (error) {
    console.error('[v0] draft persistence failed', error)
    return NextResponse.json({ error: 'Unable to save this outreach draft.' }, { status: 500 })
  }
}
