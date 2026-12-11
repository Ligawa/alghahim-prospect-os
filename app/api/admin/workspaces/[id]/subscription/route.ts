import { NextResponse } from 'next/server'
import { PLAN_KEYS, requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { service, user } = auth
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const plan = String(body.plan ?? '')
  const note = String(body.note ?? '').trim().slice(0, 300)
  const until = typeof body.until === 'string' && body.until ? new Date(body.until) : null

  if (!PLAN_KEYS.includes(plan as (typeof PLAN_KEYS)[number])) return NextResponse.json({ error: 'Choose a valid plan.' }, { status: 400 })
  if (until && (Number.isNaN(until.getTime()) || until.getTime() <= Date.now())) return NextResponse.json({ error: 'The end date must be in the future.' }, { status: 400 })

  const { data: workspace } = await service.from('workspaces').select('id').eq('id', id).maybeSingle()
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })
  const { data: current } = await service.from('workspace_subscriptions').select('*').eq('workspace_id', id).maybeSingle()
  const now = new Date().toISOString()

  if (plan === 'free') {
    if (current) {
      const { error } = await service.from('workspace_subscriptions').update({ status: 'cancelled', current_period_end: null, last_reference: `manual-${Date.now()}`, updated_at: now }).eq('workspace_id', id)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    }
  } else {
    const row = { plan, status: until ? 'non-renewing' : 'active', current_period_end: until ? until.toISOString() : null, last_reference: `manual-${Date.now()}`, updated_at: now }
    const { error } = current
      ? await service.from('workspace_subscriptions').update(row).eq('workspace_id', id)
      : await service.from('workspace_subscriptions').insert({ workspace_id: id, ...row })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  }

  await recordAuditEvent(service, { actorId: user.id, workspaceId: id, eventType: 'admin_subscription_override', metadata: { from: current ? { plan: current.plan, status: current.status } : null, to: { plan, until: until?.toISOString() ?? null }, note } })
  return NextResponse.json({ updated: true, warning: current?.paystack_subscription_code ? 'This workspace has a live Paystack subscription. A later Paystack webhook can overwrite this manual change.' : null })
}
