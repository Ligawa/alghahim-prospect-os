import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { activateFromReference } from '@/lib/billing'

export async function GET(request: Request) {
  const url = new URL(request.url)
  const reference = url.searchParams.get('reference') ?? url.searchParams.get('trxref')
  const destination = new URL('/subscribe/complete', url)
  if (!reference) {
    destination.searchParams.set('status', 'failed')
    return NextResponse.redirect(destination)
  }
  try {
    const service = createServiceClient()
    const result = await activateFromReference(service, reference)
    if (result.ok) {
      await service.from('onboarding_invites').update({ status: 'paid', updated_at: new Date().toISOString() }).eq('workspace_id', result.workspaceId).in('status', ['pending', 'password_set'])
    }
    destination.searchParams.set('status', result.ok ? 'success' : 'failed')
  } catch (error) {
    console.error('[billing] subscribe callback verification failed', error)
    destination.searchParams.set('status', 'pending')
  }
  return NextResponse.redirect(destination)
}
