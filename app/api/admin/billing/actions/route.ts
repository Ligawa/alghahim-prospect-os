import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { BILLING_CONFIG, addDays, isPlanKey } from '@/lib/billing-plans'
import { recordAuditEvent } from '@/lib/audit'
import { startPayHeroCheckout } from '@/lib/payhero-billing'

/**
 * Manual billing actions for the admin console (info@alghahim.co.ke only,
 * Wilson 11 Dec 2026): pilot grant/extend/end/convert, grace extension,
 * mark paid/comp, suspend/reactivate. Every action is audited.
 */
const ACTIONS = ['grant_pilot', 'extend_pilot', 'end_pilot', 'convert_pilot_comp', 'convert_pilot_stk', 'extend_grace', 'mark_paid', 'suspend', 'reactivate'] as const

export async function POST(request: Request) {
  const auth = await requireAdminApi('billing')
  if ('error' in auth) return auth.error
  const { service, user } = auth
  const body = await request.json().catch(() => ({}))
  const workspaceId = String(body.workspaceId ?? '')
  const action = String(body.action ?? '')
  const days = Math.min(365, Math.max(1, Number(body.days ?? BILLING_CONFIG.pilotDays) || BILLING_CONFIG.pilotDays))
  const plan = isPlanKey(body.plan) ? body.plan : 'growth'
  if (!workspaceId || !(ACTIONS as readonly string[]).includes(action)) {
    return NextResponse.json({ error: 'Choose a workspace and a valid billing action.' }, { status: 400 })
  }

  const { data: existing } = await service.from('workspace_subscriptions').select('*').eq('workspace_id', workspaceId).maybeSingle()
  const now = new Date()
  const base = {
    workspace_id: workspaceId,
    plan: existing?.plan && isPlanKey(existing.plan) ? existing.plan : plan,
    provider: 'payhero',
    updated_at: now.toISOString(),
  }
  let update: Record<string, unknown> | null = null
  let detail = ''

  if (action === 'grant_pilot' || action === 'extend_pilot') {
    const currentEnd = existing?.trial_ends_at ? new Date(existing.trial_ends_at) : null
    const from = action === 'extend_pilot' && currentEnd && currentEnd > now ? currentEnd : now
    const trialEnd = addDays(from, days)
    update = {
      ...base, plan, status: 'trial',
      current_period_start: existing?.current_period_start ?? now.toISOString(),
      current_period_end: trialEnd.toISOString(),
      trial_started_at: existing?.trial_started_at ?? now.toISOString(),
      trial_ends_at: trialEnd.toISOString(),
      grace_ends_at: addDays(trialEnd, BILLING_CONFIG.graceDays).toISOString(),
    }
    detail = `Pilot ${action === 'grant_pilot' ? 'granted' : 'extended'} by ${days} days until ${trialEnd.toISOString()}`
  } else if (action === 'end_pilot') {
    update = { ...base, status: 'past_due', current_period_end: now.toISOString(), trial_ends_at: now.toISOString(), grace_ends_at: addDays(now, BILLING_CONFIG.graceDays).toISOString() }
    detail = 'Pilot ended by admin; 2-day grace started'
  } else if (action === 'convert_pilot_comp' || action === 'mark_paid') {
    const periodEnd = addDays(now, BILLING_CONFIG.cycleDays)
    update = { ...base, plan, status: 'active', current_period_start: now.toISOString(), current_period_end: periodEnd.toISOString(), grace_ends_at: null, trial_ends_at: null, last_payment_at: now.toISOString() }
    detail = `Marked paid/comp for 30 days until ${periodEnd.toISOString()}`
  } else if (action === 'extend_grace') {
    const graceEnd = addDays(now, days)
    update = { ...base, status: 'past_due', grace_ends_at: graceEnd.toISOString() }
    detail = `Grace extended ${days} days until ${graceEnd.toISOString()}`
  } else if (action === 'suspend') {
    update = { ...base, status: 'read_only', grace_ends_at: now.toISOString() }
    detail = 'Suspended by admin'
  } else if (action === 'reactivate') {
    const periodEnd = existing?.current_period_end && new Date(existing.current_period_end) > now ? existing.current_period_end : addDays(now, BILLING_CONFIG.cycleDays).toISOString()
    update = { ...base, status: 'active', current_period_end: periodEnd, grace_ends_at: null }
    detail = `Reactivated until ${periodEnd}`
  } else if (action === 'convert_pilot_stk') {
    const phone = String(body.phone ?? existing?.billing_phone ?? '').trim()
    if (!phone) return NextResponse.json({ error: 'No billing phone on file for this workspace.' }, { status: 400 })
    const { data: membership } = await service.from('workspace_members').select('user_id').eq('workspace_id', workspaceId).eq('role', 'workspace_admin').limit(1).maybeSingle()
    if (!membership?.user_id) return NextResponse.json({ error: 'Workspace has no admin member.' }, { status: 400 })
    try {
      const origin = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin
      const checkout = await startPayHeroCheckout(service, { workspaceId, userId: membership.user_id, userEmail: null, plan, phoneNumber: phone, origin })
      await recordAuditEvent(service, { actorId: user.id, workspaceId, eventType: 'admin_billing_action', metadata: { action, plan, reference: checkout.reference } })
      return NextResponse.json({ ok: true, detail: `STK prompt sent for ${plan}`, reference: checkout.reference })
    } catch (error) {
      return NextResponse.json({ error: error instanceof Error ? error.message : 'Could not send STK prompt.' }, { status: 502 })
    }
  }

  if (!update) return NextResponse.json({ error: 'Unsupported action.' }, { status: 400 })
  const { error } = await service.from('workspace_subscriptions').upsert(update, { onConflict: 'workspace_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await recordAuditEvent(service, { actorId: user.id, workspaceId, eventType: 'admin_billing_action', metadata: { action, days, plan, detail } })
  return NextResponse.json({ ok: true, detail })
}
