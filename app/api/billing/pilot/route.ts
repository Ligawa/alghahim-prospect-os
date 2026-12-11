import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { payHeroBillingEnabled, startPilot } from '@/lib/payhero-billing'
import { normalizePhone } from '@/lib/signup-guard'

export async function POST(request: Request) {
  if (!payHeroBillingEnabled()) return NextResponse.json({ error: 'M-Pesa billing is not switched on yet.' }, { status: 403 })
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  if (!workspaceId) return NextResponse.json({ error: 'workspaceId is required.' }, { status: 400 })

  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })

  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (membership?.role !== 'workspace_admin') return NextResponse.json({ error: 'Only the Workspace Owner/Admin can start the pilot.' }, { status: 403 })

  // Pilot eligibility (PR-A): verified email + one pilot per phone.
  if (!user.email_confirmed_at) {
    return NextResponse.json({ error: 'Verify your email first — check your inbox for the verification link, then start your free pilot.' }, { status: 403 })
  }
  const { data: ownSub } = await service.from('workspace_subscriptions').select('billing_phone').eq('workspace_id', workspaceId).maybeSingle()
  const phone = normalizePhone(String(ownSub?.billing_phone ?? user.user_metadata?.phone ?? ''))
  if (phone) {
    const { data: priorPilots } = await service.from('workspace_subscriptions')
      .select('workspace_id, billing_phone, trial_started_at')
      .not('trial_started_at', 'is', null).neq('workspace_id', workspaceId).limit(1000)
    if ((priorPilots ?? []).some((row) => normalizePhone(String(row.billing_phone ?? '')) === phone)) {
      return NextResponse.json({ error: 'The free pilot has already been used with this phone number. Choose a plan to continue.' }, { status: 409 })
    }
  }

  const result = await startPilot(service, workspaceId)
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 409 })
  return NextResponse.json(result)
}
