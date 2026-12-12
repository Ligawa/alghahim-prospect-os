import nodemailer from 'nodemailer'
import { createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
import { BirdError, birdConfigured, sendBirdSms } from '@/lib/bird'
import { normalizeKenyanMobile } from '@/lib/phone'
import { countMonthlySms, getWorkspaceEntitlements } from '@/lib/entitlements'
import { unsubscribeUrl } from '@/lib/unsubscribe'
import { resolveSavedLeadRowId } from '@/lib/contact-enrichment'
import { authorizeEmailSend, claimEnrollment, releaseEnrollmentClaim } from '@/lib/email-send-gate'

function appOrigin() {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim()
  if (configured) return configured
  const deployment = process.env.VERCEL_URL?.trim()
  return deployment ? `https://${deployment}` : 'http://localhost:3000'
}

export function emailBody(body: string, leadId: string) {
  const link = unsubscribeUrl(appOrigin(), leadId)
  return `${body}\n\n---\nTo stop receiving these emails, unsubscribe here: ${link}`
}

export function emailHeaders(leadId: string) {
  const link = unsubscribeUrl(appOrigin(), leadId)
  return { 'List-Unsubscribe': `<${link}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' }
}

type Service = ReturnType<typeof createServiceClient>
type Enrollment = { id: string; user_id: string; lead_id: string; campaign_id: string; current_step: number }
type Step = { step_order: number; delay_days: number; subject: string; body: string }

const OPT_OUT_NOTICE = 'Reply STOP to opt out.'

async function advanceEnrollment(supabase: Service, enrollment: Enrollment, step: Step) {
  const nextStep = enrollment.current_step + 1
  const { count: remainingSteps } = await supabase.from('campaign_steps').select('id', { count: 'exact', head: true }).eq('campaign_id', enrollment.campaign_id).gte('step_order', nextStep)
  await supabase.from('campaign_enrollments').update(remainingSteps ? { current_step: nextStep, next_send_at: new Date(Date.now() + Math.max(1, step.delay_days) * 86400000).toISOString() } : { current_step: nextStep, status: 'completed', next_send_at: null }).eq('id', enrollment.id)
}

async function sendEmailStep(supabase: Service, enrollment: Enrollment, step: Step, workspaceId: string): Promise<'sent' | 'suppressed' | 'blocked' | 'failed'> {
  const { data: preference } = await supabase.from('contact_preferences').select('email_status').eq('lead_id', enrollment.lead_id).maybeSingle()
  // Enrolments key by leads.id; contact_enrichment.lead_id is the
  // saved_leads row id — resolve it user-scoped before reading.
  const savedLeadRowId = await resolveSavedLeadRowId(supabase, enrollment.user_id, enrollment.lead_id).catch(() => null)
  const { data: contact } = savedLeadRowId
    ? await supabase.from('contact_enrichment').select('email, email_verified').eq('lead_id', savedLeadRowId).eq('user_id', enrollment.user_id).maybeSingle()
    : { data: null }
  if (!contact?.email || !contact.email_verified || ['bounced', 'unsubscribed'].includes(preference?.email_status ?? '')) { await supabase.from('campaign_enrollments').update({ status: preference?.email_status === 'unsubscribed' ? 'unsubscribed' : 'bounced' }).eq('id', enrollment.id); return 'suppressed' }
  const { data: smtp } = await supabase.from('workspace_smtp_settings').select('host, port, username, password_encrypted, encryption, from_name, from_email').eq('workspace_id', workspaceId).maybeSingle()
  if (!smtp) return 'failed'
  const gate = await authorizeEmailSend(supabase, { workspaceId, recipients: [contact.email], leadId: enrollment.lead_id, channel: 'campaign' })
  if (!gate.allowed) {
    if (gate.code === 'suppressed') { await supabase.from('campaign_enrollments').update({ status: 'unsubscribed', next_send_at: null }).eq('id', enrollment.id); return 'suppressed' }
    return 'blocked'
  }
  try {
    const transport = nodemailer.createTransport({ host: smtp.host, port: smtp.port, secure: smtp.encryption === 'ssl', requireTLS: smtp.encryption === 'starttls', auth: { user: smtp.username, pass: decryptSmtpPassword(smtp.password_encrypted) } })
    await transport.sendMail({ from: `${smtp.from_name} <${smtp.from_email}>`, to: contact.email, subject: step.subject, text: emailBody(step.body, enrollment.lead_id), headers: emailHeaders(enrollment.lead_id) })
    await supabase.from('email_events').insert({ user_id: enrollment.user_id, lead_id: enrollment.lead_id, campaign_id: enrollment.campaign_id, enrollment_id: enrollment.id, event_type: 'sent', recipient: contact.email, metadata: { step: enrollment.current_step, channel: 'email' } })
    await advanceEnrollment(supabase, enrollment, step)
    return 'sent'
  } catch (sendError) { console.error('[v0] campaign email failed', sendError); return 'failed' }
}

async function sendSmsStep(supabase: Service, enrollment: Enrollment, step: Step, workspaceId: string) {
  const { data: preference } = await supabase.from('contact_preferences').select('sms_status').eq('lead_id', enrollment.lead_id).maybeSingle()
  if (preference?.sms_status === 'opted_out') { await supabase.from('campaign_enrollments').update({ status: 'unsubscribed', next_send_at: null }).eq('id', enrollment.id); return false }
  const savedLeadRowId = await resolveSavedLeadRowId(supabase, enrollment.user_id, enrollment.lead_id).catch(() => null)
  const { data: contact } = savedLeadRowId
    ? await supabase.from('contact_enrichment').select('phone').eq('lead_id', savedLeadRowId).eq('user_id', enrollment.user_id).maybeSingle()
    : { data: null }
  let rawPhone = contact?.phone ?? null
  if (!rawPhone) { const { data: lead } = await supabase.from('leads').select('phone').eq('id', enrollment.lead_id).maybeSingle(); rawPhone = lead?.phone ?? null }
  const phone = normalizeKenyanMobile(rawPhone)
  if (!phone.ok) {
    await supabase.from('contact_preferences').upsert({ lead_id: enrollment.lead_id, user_id: enrollment.user_id, sms_status: 'invalid', updated_at: new Date().toISOString() }, { onConflict: 'lead_id' })
    await supabase.from('campaign_enrollments').update({ status: 'bounced', next_send_at: null }).eq('id', enrollment.id)
    return false
  }
  if (!birdConfigured()) return false
  const text = /\bSTOP\b/i.test(step.body) ? step.body : `${step.body}\n${OPT_OUT_NOTICE}`
  const base = { workspace_id: workspaceId, user_id: enrollment.user_id, lead_id: enrollment.lead_id, campaign_id: enrollment.campaign_id, enrollment_id: enrollment.id, recipient: phone.e164, body: text }
  try {
    const result = await sendBirdSms(phone.e164, text)
    await supabase.from('sms_messages').insert({ ...base, provider_message_id: result.id, status: result.status })
    await supabase.from('email_events').insert({ user_id: enrollment.user_id, lead_id: enrollment.lead_id, campaign_id: enrollment.campaign_id, enrollment_id: enrollment.id, event_type: 'sent', recipient: phone.e164, metadata: { step: enrollment.current_step, channel: 'sms', providerMessageId: result.id } })
    await advanceEnrollment(supabase, enrollment, step)
    return true
  } catch (sendError) {
    const message = sendError instanceof Error ? sendError.message : 'SMS send failed.'
    console.error('[v0] campaign sms failed', message)
    if (sendError instanceof BirdError && sendError.retryable) return false
    await supabase.from('sms_messages').insert({ ...base, status: 'sending_failed', error: message })
    await supabase.from('campaign_enrollments').update({ status: 'bounced', next_send_at: null }).eq('id', enrollment.id)
    return false
  }
}

export async function processDueEnrollments(supabase: Service, scope: { userId?: string; campaignId?: string } = {}) {
  let query = supabase.from('campaign_enrollments').select('id, user_id, lead_id, campaign_id, current_step, next_send_at, campaigns!inner(status, workspace_id, channel)').eq('status', 'active').lte('next_send_at', new Date().toISOString()).eq('campaigns.status', 'active').limit(100)
  if (scope.userId) query = query.eq('user_id', scope.userId)
  if (scope.campaignId) query = query.eq('campaign_id', scope.campaignId)
  const { data: enrollments, error } = await query
  if (error) throw new Error(error.message)
  let sent = 0
  let smsSent = 0
  let smsBlocked = 0
  let emailBlocked = 0
  let claimedSkips = 0
  const smsRemaining = new Map<string, number>()
  for (const enrollment of enrollments ?? []) {
    const campaign = Array.isArray(enrollment.campaigns) ? enrollment.campaigns[0] : enrollment.campaigns
    const claim = await claimEnrollment(supabase, 'campaign_enrollments', enrollment.id)
    if (!claim.claimed) { claimedSkips++; continue }
    try {
    const { data: step } = await supabase.from('campaign_steps').select('step_order, delay_days, subject, body').eq('campaign_id', enrollment.campaign_id).eq('step_order', enrollment.current_step).maybeSingle()
    if (!step) { await supabase.from('campaign_enrollments').update({ status: 'completed', next_send_at: null }).eq('id', enrollment.id); continue }
    if (campaign.channel === 'sms') {
      if (!smsRemaining.has(campaign.workspace_id)) {
        const plan = await getWorkspaceEntitlements(supabase, campaign.workspace_id)
        smsRemaining.set(campaign.workspace_id, plan.sms ? plan.monthlySms - (await countMonthlySms(supabase, campaign.workspace_id)) : 0)
      }
      const remaining = smsRemaining.get(campaign.workspace_id) ?? 0
      if (remaining <= 0) { smsBlocked++; continue }
      if (await sendSmsStep(supabase, enrollment, step, campaign.workspace_id)) { sent++; smsSent++; smsRemaining.set(campaign.workspace_id, remaining - 1) }
    }
    else {
      const outcome = await sendEmailStep(supabase, enrollment, step, campaign.workspace_id)
      if (outcome === 'sent') sent++
      else if (outcome === 'blocked') emailBlocked++
    }
    } finally {
      await releaseEnrollmentClaim(supabase, 'campaign_enrollments', enrollment.id, claim.token)
    }
  }
  return { processed: enrollments?.length ?? 0, sent, smsSent, smsBlocked, emailBlocked, claimedSkips }
}
