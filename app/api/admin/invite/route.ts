import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user || user.app_metadata?.role !== 'admin') return NextResponse.json({ error: 'Only administrators can invite users.' }, { status: 403 })
    const { email, password, displayName, role = 'sdr' } = await request.json()
    if (!email || !password || !displayName) return NextResponse.json({ error: 'Name, email, and temporary password are required.' }, { status: 400 })
    if (!['admin', 'manager', 'sdr'].includes(role)) return NextResponse.json({ error: 'Choose a valid role.' }, { status: 400 })
    const service = createServiceClient()
    const { data: created, error: createError } = await service.auth.admin.createUser({ email: String(email).trim().toLowerCase(), password, email_confirm: true, app_metadata: { role }, user_metadata: { full_name: displayName } })
    if (createError) return NextResponse.json({ error: createError.message }, { status: 400 })
    const { error: memberError } = await service.from('team_members').upsert({ user_id: created.user.id, role, display_name: displayName }, { onConflict: 'user_id' })
    if (memberError) throw memberError
    return NextResponse.json({ member: { user_id: created.user.id, role, display_name: displayName } })
  } catch (error) {
    console.error('[v0] invite user failed', error)
    return NextResponse.json({ error: 'Unable to invite this user.' }, { status: 500 })
  }
}
