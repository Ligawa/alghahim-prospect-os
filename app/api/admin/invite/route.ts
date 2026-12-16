import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'
import { getSubscriptionRow, getWorkspaceEntitlements, seatCapFor, upgradeRequired } from '@/lib/entitlements'
import { isAdminEmail } from '@/lib/admin-auth'

export async function POST(request: Request) {
  try {
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
    if (!isAdminEmail(user.email)) return NextResponse.json({ error: 'Admin access is restricted to info@alghahim.co.ke.' }, { status: 403 })
    const { email, password, displayName, role = 'sdr', workspaceId } = await request.json()
    if (!email || !password || !displayName || !workspaceId) return NextResponse.json({ error: 'Workspace, name, email, and temporary password are required.' }, { status: 400 })
    if (!['workspace_admin', 'manager', 'sdr'].includes(role)) return NextResponse.json({ error: 'Choose a valid workspace role.' }, { status: 400 })
    const service = createServiceClient()
    const plan = await getWorkspaceEntitlements(service, workspaceId)
    const cap = seatCapFor(await getSubscriptionRow(service, workspaceId))
    const { count: memberCount } = await service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)
    if ((memberCount ?? 0) >= cap) return upgradeRequired(`${plan.label} paid seats: this workspace has paid for ${cap} seat${cap === 1 ? '' : 's'} and they are all in use. Pay for an extra seat in Billing before inviting.`)
    const { data: created, error: createError } = await service.auth.admin.createUser({ email: String(email).trim().toLowerCase(), password, email_confirm: true, app_metadata: { role }, user_metadata: { full_name: displayName } })
    if (createError) return NextResponse.json({ error: createError.message }, { status: 400 })
    const { error: memberError } = await service.from('workspace_members').upsert({ workspace_id: workspaceId, user_id: created.user.id, role }, { onConflict: 'workspace_id,user_id' })
    if (memberError) throw memberError
    await recordAuditEvent(service, { actorId: user.id, workspaceId, eventType: 'member_invited', metadata: { invitedUserId: created.user.id, role, displayName, email: String(email).trim().toLowerCase() } })
    return NextResponse.json({ member: { user_id: created.user.id, role, display_name: displayName } })
  } catch (error) {
    console.error('[v0] invite user failed', error)
    return NextResponse.json({ error: 'Unable to invite this user.' }, { status: 500 })
  }
}
