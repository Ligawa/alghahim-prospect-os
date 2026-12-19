import { NextResponse } from 'next/server'
import { verifyTurnstile } from '@/lib/signup-guard'

/** Login Turnstile gate (Wilson, 19 Dec 2026): same fail-closed verify as
 * signup, checked server-side before the client calls Supabase sign-in. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ''
  if (!(await verifyTurnstile(body.turnstileToken, ip))) {
    return NextResponse.json({ error: 'Verification check failed. Please try again.' }, { status: 403 })
  }
  return NextResponse.json({ ok: true })
}
