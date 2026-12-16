import { NextResponse } from 'next/server'
import { canManageWorkspace } from '@/lib/entitlements'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { isPlanKey } from '@/lib/billing-plans'
import { PayHeroError } from '@/lib/payhero'
import { startPayHeroCheckout } from '@/lib/payhero-billing'
import { isAdminEmail } from '@/lib/admin-identity'

function requestOrigin(request: Request) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  return host ? `${proto}://${host}` : new URL(request.url).origin
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  const testPayment = body.testPayment === true
  const plan: unknown = testPayment ? 'starter' : body.plan
  const phoneNumber = typeof body.phoneNumber === 'string' ? body.phoneNumber : ''
  if (!workspaceId || !isPlanKey(plan)) return NextResponse.json({ error: 'Choose a valid plan.' }, { status: 400 })
  if (!phoneNumber) return NextResponse.json({ error: 'Enter the M-Pesa number to send the payment prompt to.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  if (testPayment && !isAdminEmail(user.email)) {
    return NextResponse.json({ error: 'The KES 1 test payment is restricted to the super-admin account.' }, { status: 403 })
  }

  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!canManageWorkspace(membership?.role)) return NextResponse.json({ error: 'Only the Workspace Owner/Admin can change the plan.' }, { status: 403 })

  try {
    const result = await startPayHeroCheckout(service, {
      workspaceId,
      userId: user.id,
      userEmail: user.email ?? null,
      customerName: typeof user.user_metadata?.full_name === 'string' ? user.user_metadata.full_name : null,
      plan,
      period: testPayment ? 'monthly' : body.period === 'annual' ? 'annual' : 'monthly',
      testPaymentPeriod: testPayment && body.testPaymentPeriod === 'annual' ? 'annual' : 'monthly',
      phoneNumber,
      origin: requestOrigin(request),
      testPayment,
      promoCode: typeof body.promoCode === 'string' ? body.promoCode : null,
    })
    return NextResponse.json(result)
  } catch (error) {
    const status = error instanceof PayHeroError ? error.status : 502
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not start M-Pesa checkout.' }, { status })
  }
}
