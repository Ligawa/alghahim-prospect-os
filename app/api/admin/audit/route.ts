import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const service = createServiceClient()
  const { data: admin } = await service.from('app_admin_roles').select('role').eq('user_id', user.id).eq('role', 'super_admin').maybeSingle()
  if (!admin) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const { data, error } = await service.from('workspace_audit_events').select('id, workspace_id, actor_id, event_type, metadata, created_at').order('created_at', { ascending: false }).limit(100)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ events: data ?? [], refreshedAt: new Date().toISOString() })
}
