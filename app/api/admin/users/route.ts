import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'

export async function GET() {
  const auth = await requireAdminApi('users')
  if ('error' in auth) return auth.error
  const { service } = auth

  const [users, members, workspaces, profiles, admins] = await Promise.all([
    listAllAuthUsers(service),
    service.from('workspace_members').select('user_id, workspace_id, role'),
    service.from('workspaces').select('id, name'),
    service.from('profiles').select('id, full_name, company_name'),
    service.from('app_admin_roles').select('user_id').eq('role', 'super_admin'),
  ])

  const workspaceName = new Map((workspaces.data ?? []).map((workspace) => [workspace.id, workspace.name]))
  const profileById = new Map((profiles.data ?? []).map((profile) => [profile.id, profile]))
  const superAdmins = new Set((admins.data ?? []).map((admin) => admin.user_id))

  const rows = users
    .map((user) => ({
      id: user.id,
      email: user.email ?? null,
      full_name: profileById.get(user.id)?.full_name ?? user.user_metadata?.full_name ?? null,
      company_name: profileById.get(user.id)?.company_name ?? user.user_metadata?.company_name ?? null,
      phone: user.user_metadata?.phone ?? null,
      created_at: user.created_at,
      last_sign_in_at: user.last_sign_in_at ?? null,
      confirmed: !!user.email_confirmed_at,
      suspended: !!user.banned_until && new Date(user.banned_until) > new Date(),
      approval_status: user.app_metadata?.approval_status ?? 'approved',
      super_admin: superAdmins.has(user.id),
      memberships: (members.data ?? []).filter((member) => member.user_id === user.id).map((member) => ({ workspace_id: member.workspace_id, workspace_name: workspaceName.get(member.workspace_id) ?? 'Unknown', role: member.role })),
    }))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())

  return NextResponse.json({ users: rows, currentUserId: auth.user.id })
}

export async function POST(request: Request) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { service, user } = auth
  const body = await request.json().catch(() => ({}))
  const action = String(body.action ?? '')
  const userId = String(body.userId ?? '')
  if (!userId) return NextResponse.json({ error: 'userId is required.' }, { status: 400 })

  const { data: target } = await service.auth.admin.getUserById(userId)
  if (!target?.user) return NextResponse.json({ error: 'User not found.' }, { status: 404 })

  if (action === 'approve') {
    const { error } = await service.auth.admin.updateUserById(userId, { app_metadata: { ...target.user.app_metadata, approval_status: 'approved', approved_at: new Date().toISOString(), approved_by: user.id } })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, eventType: 'admin_user_approved', metadata: { userId, email: target.user.email } })
    return NextResponse.json({ ok: true, message: 'Account approved. The user can now sign in and start using the services.' })
  }

  if (action === 'suspend' || action === 'unsuspend') {
    if (userId === user.id) return NextResponse.json({ error: 'You cannot suspend your own account.' }, { status: 409 })
    const { error } = await service.auth.admin.updateUserById(userId, { ban_duration: action === 'suspend' ? '876000h' : 'none' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, eventType: action === 'suspend' ? 'admin_user_suspended' : 'admin_user_unsuspended', metadata: { userId, email: target.user.email } })
    return NextResponse.json({ ok: true })
  }

  if (action === 'grant_super_admin') {
    const { error } = await service.from('app_admin_roles').upsert({ user_id: userId, role: 'super_admin' }, { onConflict: 'user_id,role' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, eventType: 'admin_super_admin_granted', metadata: { userId, email: target.user.email } })
    return NextResponse.json({ ok: true })
  }

  if (action === 'revoke_super_admin') {
    if (userId === user.id) return NextResponse.json({ error: 'You cannot remove your own Super Admin access.' }, { status: 409 })
    const { count } = await service.from('app_admin_roles').select('user_id', { count: 'exact', head: true }).eq('role', 'super_admin')
    if ((count ?? 0) <= 1) return NextResponse.json({ error: 'The platform needs at least one Super Admin.' }, { status: 409 })
    const { error } = await service.from('app_admin_roles').delete().eq('user_id', userId).eq('role', 'super_admin')
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, eventType: 'admin_super_admin_revoked', metadata: { userId, email: target.user.email } })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
