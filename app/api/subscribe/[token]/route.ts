import { randomUUID } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { BILLING_CURRENCY, PLANS, PaystackError, ensurePlan, initializeSubscriptionCheckout, isPlanKey, paystackConfigured, toSubunit } from '@/lib/paystack'
import { hashInviteToken, requestOrigin, resolveInviteState, type InviteRow } from '@/lib/onboarding'
import { recordAuditEvent } from '@/lib/audit'

const INVITE_COLUMNS = 'id, workspace_id, owner_user_id, owner_email, owner_name, plan, status, expires_at'

export async function POST(request: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const body = await request.json().catch(() => ({}))
  const password = typeof body.password === 'string' ? body.password : ''

  const service = createServiceClient()
  const { data: invite } = await service.from('onboarding_invites').select(INVITE_COLUMNS).eq('token_hash', hashInviteToken(token)).maybeSingle<InviteRow>()
  if (!invite || !isPlanKey(invite.plan)) return NextResponse.json({ error: 'This subscription link is not valid.' }, { status: 404 })

  const { data: subscription } = await service.from('workspace_subscriptions').select('status').eq('workspace_id', invite.workspace_id).maybeSingle()
  const state = resolveInviteState(invite, subscription?.status ?? null)
  if (state === 'revoked') return NextResponse.json({ error: 'This link was cancelled. Ask Alghahim Africa for a new one.' }, { status: 410 })
  if (state === 'expired') return NextResponse.json({ error: 'This link has expired. Ask Alghahim Africa to send a new one.' }, { status: 410 })
  if (state === 'paid') return NextResponse.json({ error: 'This subscription is already active. Sign in to continue.' }, { status: 409 })
  if (!paystackConfigured()) return NextResponse.json({ error: 'Payments are not available right now. Please try again shortly.' }, { status: 503 })

  if (state === 'ready') {
    if (password.length < 12) return NextResponse.json({ error: 'Choose a password with at least 12 characters.' }, { status: 400 })
    const { error: passwordError } = await service.auth.admin.updateUserById(invite.owner_user_id, { password })
    if (passwordError) return NextResponse.json({ error: passwordError.message || 'Unable to set your password.' }, { status: 400 })
    const now = new Date().toISOString()
    await service.from('onboarding_invites').update({ status: 'password_set', password_set_at: now, updated_at: now }).eq('id', invite.id)
    await recordAuditEvent(service, { actorId: invite.owner_user_id, workspaceId: invite.workspace_id, eventType: 'onboarding_password_set', metadata: { inviteId: invite.id } })
  }

  const plan = PLANS[invite.plan]
  const amount = toSubunit(plan.monthlyPrice)
  const reference = `pos-${randomUUID()}`
  try {
    const paystackPlan = await ensurePlan(plan.key)
    await service.from('billing_transactions').insert({ reference, workspace_id: invite.workspace_id, user_id: invite.owner_user_id, plan: plan.key, amount, currency: BILLING_CURRENCY })
    const checkout = await initializeSubscriptionCheckout({
      email: invite.owner_email,
      planCode: paystackPlan.code,
      amount,
      reference,
      callbackUrl: `${requestOrigin(request)}/api/subscribe/callback`,
      metadata: { workspace_id: invite.workspace_id, plan: plan.key, user_id: invite.owner_user_id, invite_id: invite.id },
    })
    await recordAuditEvent(service, { actorId: invite.owner_user_id, workspaceId: invite.workspace_id, eventType: 'billing_checkout_started', metadata: { plan: plan.key, reference, inviteId: invite.id } })
    return NextResponse.json({ url: checkout.authorization_url, passwordSet: true })
  } catch (error) {
    await service.from('billing_transactions').update({ status: 'init_failed', updated_at: new Date().toISOString() }).eq('reference', reference)
    const message = error instanceof Error ? error.message : 'Could not start checkout.'
    return NextResponse.json({ error: message, passwordSet: true }, { status: error instanceof PaystackError && error.status < 500 ? 400 : 502 })
  }
}
