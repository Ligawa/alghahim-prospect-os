import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { suppressionForResendEvent, verifyResendSignature, type ResendEvent } from '@/lib/resend-webhook'

/**
 * Resend bounce/complaint webhook (security PR-C). Configure in Resend
 * with RESEND_WEBHOOK_SECRET in Vercel. Hard bounces and complaints
 * become GLOBAL suppressions; events are deduped by svix-id.
 */
export async function POST(request: Request) {
  const payload = await request.text()
  const id = request.headers.get('svix-id')
  const verified = verifyResendSignature({
    secret: process.env.RESEND_WEBHOOK_SECRET,
    id,
    timestamp: request.headers.get('svix-timestamp'),
    signature: request.headers.get('svix-signature'),
    payload,
  })
  if (!verified || !id) return NextResponse.json({ error: 'Invalid webhook signature.' }, { status: 401 })

  let event: ResendEvent
  try { event = JSON.parse(payload) as ResendEvent } catch {
    return NextResponse.json({ error: 'Invalid payload.' }, { status: 400 })
  }
  const suppressions = suppressionForResendEvent(event)
  const service = createServiceClient()
  const { error: dedupeError } = await service.from('email_webhook_events').insert({
    provider: 'resend', provider_event_id: id, event_type: event.type ?? 'unknown',
    recipient: suppressions[0]?.email ?? null,
  })
  if (dedupeError) {
    if (/duplicate|unique/i.test(dedupeError.message ?? '')) return NextResponse.json({ ok: true, duplicate: true })
    return NextResponse.json({ error: 'Webhook storage unavailable.' }, { status: 503 })
  }
  for (const suppression of suppressions) {
    const { error } = await service.from('outreach_suppressions').insert({
      email: suppression.email, reason: suppression.reason, scope: 'global', source: 'resend_webhook',
    })
    if (error && !/duplicate|unique/i.test(error.message ?? '')) {
      return NextResponse.json({ error: 'Suppression could not be recorded.' }, { status: 503 })
    }
  }
  return NextResponse.json({ ok: true, suppressed: suppressions.length })
}
