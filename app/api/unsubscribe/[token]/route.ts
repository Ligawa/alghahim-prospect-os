import { createServiceClient } from '@/lib/supabase/server'
import { readUnsubscribeToken, unsubscribeError, unsubscribePage } from '@/lib/unsubscribe'

async function unsubscribe(token: string) {
  const parsed = readUnsubscribeToken(token)
  if (!parsed) return unsubscribeError('This unsubscribe link is invalid or has expired.', 400)

  const service = createServiceClient()
  const { data: lead } = await service.from('leads').select('id, user_id, emails').eq('id', parsed.leadId).maybeSingle()
  if (!lead) return unsubscribeError('This unsubscribe link is no longer valid.', 404)
  const now = new Date().toISOString()
  const { error } = await service.from('contact_preferences').upsert({
    lead_id: parsed.leadId,
    user_id: lead.user_id,
    email_status: 'unsubscribed',
    updated_at: now,
  }, { onConflict: 'lead_id' })
  if (error) return unsubscribeError('We could not update your preference. Please try again later.', 500)

  await service.from('campaign_enrollments').update({ status: 'unsubscribed', next_send_at: null }).eq('lead_id', parsed.leadId).eq('status', 'active')
  await service.from('sequence_enrollments').update({ status: 'unsubscribed', next_send_at: null }).eq('lead_id', parsed.leadId).eq('status', 'active')
  // Global suppression so no workspace emails this business again.
  const email = Array.isArray(lead.emails) ? lead.emails.find((e: unknown) => typeof e === 'string' && e.includes('@')) : null
  await service.from('outreach_suppressions').insert({
    email: email ? String(email).trim().toLowerCase() : null,
    lead_id: parsed.leadId, reason: 'Unsubscribed via email link — do not contact',
    scope: 'global', source: 'unsubscribe',
  })
  return unsubscribePage('You are unsubscribed', 'You will no longer receive campaign emails from this sender.')
}

export async function GET(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  return unsubscribe((await params).token)
}

export async function POST(_request: Request, { params }: { params: Promise<{ token: string }> }) {
  return unsubscribe((await params).token)
}
