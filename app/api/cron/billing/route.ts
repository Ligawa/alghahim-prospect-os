import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { payHeroBillingEnabled, reconcileBilling } from '@/lib/payhero-billing'

/**
 * Daily billing reconciliation + renewal reminders. Schedule externally
 * (for example Vercel Cron) once a day with the CRON_SECRET bearer token.
 * This never sends sequence/campaign email; sequence sending stays manual.
 */
export async function GET(request: Request) {
  const secret = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || secret !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  if (!payHeroBillingEnabled()) return NextResponse.json({ skipped: true, reason: 'PayHero billing is not switched on.' })
  try {
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin
    return NextResponse.json(await reconcileBilling(createServiceClient(), { siteUrl }))
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to reconcile billing.' }, { status: 500 })
  }
}
