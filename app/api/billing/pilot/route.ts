import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { payHeroBillingEnabled, startPilot } from '@/lib/payhero-billing'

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

  const result = await startPilot(service, workspaceId)
  if (!result.ok) return NextResponse.json({ error: result.reason }, { status: 409 })
  return NextResponse.json(result)
}
