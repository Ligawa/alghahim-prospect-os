import { NextResponse } from 'next/server'
import nodemailer from 'nodemailer'
import { createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'

export async function GET(request: Request) {
  const secret = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || secret !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  const supabase = createServiceClient()
  const now = new Date().toISOString()
  const { data: enrollments, error } = await supabase.from('campaign_enrollments').select('id, user_id, lead_id, campaign_id, current_step, next_send_at, campaigns!inner(status, workspace_id), campaign_steps!inner(step_order, delay_days, subject, body)').eq('status', 'active').lte('next_send_at', now).eq('campaigns.status', 'active').eq('campaign_steps.step_order', 1).limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  let sent = 0
  for (const enrollment of enrollments ?? []) {
    const campaign = Array.isArray(enrollment.campaigns) ? enrollment.campaigns[0] : enrollment.campaigns
    const step = Array.isArray(enrollment.campaign_steps) ? enrollment.campaign_steps[0] : enrollment.campaign_steps
    const { data: preference } = await supabase.from('contact_preferences').select('email_status').eq('lead_id', enrollment.lead_id).maybeSingle()
    const { data: contact } = await supabase.from('contact_enrichment').select('email, email_verified').eq('lead_id', enrollment.lead_id).maybeSingle()
    if (!contact?.email || !contact.email_verified || ['bounced', 'unsubscribed'].includes(preference?.email_status ?? '')) { await supabase.from('campaign_enrollments').update({ status: preference?.email_status === 'unsubscribed' ? 'unsubscribed' : 'bounced' }).eq('id', enrollment.id); continue }
    const { data: smtp } = await supabase.from('workspace_smtp_settings').select('host, port, username, password_encrypted, encryption, from_name, from_email').eq('workspace_id', campaign.workspace_id).maybeSingle()
    if (!smtp) continue
    try { const transport = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.encryption === 'ssl', requireTLS: smtp.encryption === 'starttls', auth: { user: smtp.username, pass: decryptSmtpPassword(smtp.password_encrypted) } }); await transport.sendMail({ from: `${smtp.from_name} <${smtp.from_email}>`, to: contact.email, subject: step.subject, text: step.body }); await supabase.from('email_events').insert({ user_id: enrollment.user_id, lead_id: enrollment.lead_id, campaign_id: enrollment.campaign_id, enrollment_id: enrollment.id, event_type: 'sent', recipient: contact.email, metadata: { step: enrollment.current_step } }); await supabase.from('campaign_enrollments').update({ current_step: enrollment.current_step + 1, next_send_at: new Date(Date.now() + Math.max(1, step.delay_days) * 86400000).toISOString() }).eq('id', enrollment.id); sent++ } catch (sendError) { console.error('[v0] campaign send failed', sendError) }
  }
  return NextResponse.json({ processed: enrollments?.length ?? 0, sent })
}
