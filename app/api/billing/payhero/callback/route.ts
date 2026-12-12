import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { callbackSecretMatches } from '@/lib/payhero'
import { handlePayHeroCallback, payHeroBillingEnabled } from '@/lib/payhero-billing'

/**
 * PayHero payment callback. PayHero documents no callback signature, so
 * this endpoint never activates on the payload alone: the handler verifies
 * the payment through PayHero's authenticated status API and matches it
 * against the stored intent. Duplicate callbacks are idempotent.
 */
export async function POST(request: Request) {
  if (!payHeroBillingEnabled()) return NextResponse.json({ error: 'Not enabled.' }, { status: 503 })
  const secret = new URL(request.url).searchParams.get('secret')
  if (!callbackSecretMatches(secret)) return NextResponse.json({ error: 'Invalid callback secret.' }, { status: 401 })

  const raw = await request.text().catch(() => '')
  if (raw.length > 16384) return NextResponse.json({ error: 'Payload too large.' }, { status: 413 })
  let payload: unknown = null
  try { payload = JSON.parse(raw) } catch { payload = null }
  if (!payload) return NextResponse.json({ error: 'Invalid JSON.' }, { status: 400 })
  try {
    const outcome = await handlePayHeroCallback(createServiceClient(), payload)
    return NextResponse.json({ received: true, ignored: outcome.ignored })
  } catch (error) {
    // Ask PayHero to retry by failing loudly; reconciliation also covers us.
    console.error('[payhero-callback] handling failed', error)
    return NextResponse.json({ error: 'Callback handling failed.' }, { status: 500 })
  }
}
