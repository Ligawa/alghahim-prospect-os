import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'
import { isPlanKey } from '@/lib/paystack'
import { isResendConfigured } from '@/lib/resend'
import { inviteExpiry, newInviteToken, requestOrigin, resolveInviteState, sendSubscriptionEmail, subscriptionLinkFor, type InviteRow } from '@/lib/onboarding'

async function requireSuperAdmin() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: admin } = await supabase.from('app_admin_roles').select('role').eq('user_id', user.id).eq('role', 'super_admin').maybeSingle()
  return admin ? user : null
}

export async function POST(request: Request) {
  const admin = await requireSuperAdmin()
  if (!admin) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  const inviteId = typeof body?.inviteId === 'string' ? body.inviteId : ''
  const action = body?.action
  if (!inviteId || (action !== 'resend' && action !== 'revoke')) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const service = createServiceClient()
  const { data: invite } = await service.from('onboarding_invites').select('id, workspace_id, owner_user_id, owner_email, owner_name, plan, status, expires_at').eq('id', inviteId).maybeSingle<InviteRow>()
  if (!invite || !isPlanKey(invite.plan)) return NextResponse.json({ error: 'Subscription link not found.' }, { status: 404 })

  const { data: subscription } = await service.from('workspace_subscriptions').select('status').eq('workspace_id', invite.workspace_id).maybeSingle()
  const state = resolveInviteState(invite, subscription?.status ?? null)
  if (state === 'paid') return NextResponse.json({ error: 'This business has already subscribed.' }, { status: 409 })
  if (state === 'revoked') return NextResponse.json({ error: 'This link was already cancelled.' }, { status: 409 })

  const now = new Date().toISOString()
  if (action === 'revoke') {
    await service.from('onboarding_invites').update({ status: 'revoked', updated_at: now }).eq('id', invite.id)
    await recordAuditEvent(service, { actorId: admin.id, workspaceId: invite.workspace_id, eventType: 'subscription_link_revoked', metadata: { inviteId: invite.id, ownerEmail: invite.owner_email } })
    return NextResponse.json({ revoked: true })
  }

  const { token, tokenHash } = newInviteToken()
  const expiresAt = inviteExpiry()
  const { error } = await service.from('onboarding_invites').update({ token_hash: tokenHash, expires_at: expiresAt, updated_at: now }).eq('id', invite.id)
  if (error) return NextResponse.json({ error: 'Unable to create a new link.' }, { status: 500 })

  const link = subscriptionLinkFor(requestOrigin(request), token)
  const warnings: string[] = []
  let emailed = false
  if (!isResendConfigured()) warnings.push('Email is not configured. Copy the link and send it to the owner directly.')
  else {
    const { data: company } = await service.from('workspaces').select('company_name').eq('id', invite.workspace_id).maybeSingle()
    const result = await sendSubscriptionEmail({ to: invite.owner_email, name: invite.owner_name, companyName: company?.company_name ?? 'Your business', plan: invite.plan, link, expiresAt, passwordAlreadySet: invite.status === 'password_set' }, `subscription-invite/${invite.id}/${tokenHash.slice(0, 16)}`)
    emailed = result.ok
    if (!result.ok) {
      console.error('[v0] resend subscription link failed', result.error)
      warnings.push('The email could not be sent. Copy the link and send it to the owner directly.')
    }
  }
  await recordAuditEvent(service, { actorId: admin.id, workspaceId: invite.workspace_id, eventType: 'subscription_link_resent', metadata: { inviteId: invite.id, ownerEmail: invite.owner_email, emailed } })
  return NextResponse.json({ link, emailed, warnings })
}
