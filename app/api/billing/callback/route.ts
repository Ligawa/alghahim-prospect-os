import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { activateFromReference } from '@/lib/billing'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const reference = url.searchParams.get('reference') ?? url.searchParams.get('trxref')
  const destination = new URL('/', url)
  if (!reference) {
    destination.searchParams.set('billing', 'failed')
    return NextResponse.redirect(destination)
  }
  try {
    const result = await activateFromReference(createServiceClient(), reference)
    destination.searchParams.set('billing', result.ok ? 'success' : 'failed')
  } catch (error) {
    console.error('[billing] callback verification failed', error)
    destination.searchParams.set('billing', 'pending')
  }
  return NextResponse.redirect(destination)
}
