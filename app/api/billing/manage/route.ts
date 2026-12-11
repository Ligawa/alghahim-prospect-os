import { NextResponse } from 'next/server'
import { canManageWorkspace } from '@/lib/entitlements'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { getSubscriptionManageLink } from '@/lib/paystack'

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  if (!workspaceId) return NextResponse.json({ error: 'workspaceId is required.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!canManageWorkspace(membership?.role)) return NextResponse.json({ error: 'Only the Workspace Owner/Admin can manage billing.' }, { status: 403 })

  const { data: subscription } = await service.from('workspace_subscriptions').select('paystack_subscription_code').eq('workspace_id', workspaceId).maybeSingle()
  if (!subscription?.paystack_subscription_code) return NextResponse.json({ error: 'No active Paystack subscription to manage yet.' }, { status: 404 })

  try {
    return NextResponse.json({ url: await getSubscriptionManageLink(subscription.paystack_subscription_code) })
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not open subscription management.' }, { status: 502 })
  }
}
