import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { verifyAndActivatePayHeroIntent } from '@/lib/payhero-billing'

/** Poll a payment intent; verifies against PayHero and activates on success. */
export async function GET(request: Request) {
  const reference = new URL(request.url).searchParams.get('reference') ?? ''
  if (!reference) return NextResponse.json({ error: 'reference is required.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const service = createServiceClient()
  const { data: intent } = await service.from('billing_transactions').select('workspace_id').eq('reference', reference).maybeSingle()
  if (!intent) return NextResponse.json({ error: 'Payment not found.' }, { status: 404 })
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', intent.workspace_id).eq('user_id', user.id).maybeSingle()
  if (!membership) return NextResponse.json({ error: 'You are not a member of this workspace.' }, { status: 403 })

  try {
    const result = await verifyAndActivatePayHeroIntent(service, reference)
    return NextResponse.json(result)
  } catch (error) {
    return NextResponse.json({ ok: false, status: 'pending', reason: error instanceof Error ? error.message : 'Could not check payment status.' }, { status: 502 })
  }
}
