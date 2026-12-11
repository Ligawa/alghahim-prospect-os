import { NextResponse } from 'next/server'
import { WORKSPACE_ROLES, listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'

type Role = (typeof WORKSPACE_ROLES)[number]

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAdminApi('owner')
  if ('error' in auth) return auth.error
  const { service, user } = auth
  const { id } = await params
  const body = await request.json().catch(() => ({}))
  const action = String(body.action ?? '')
  const role = String(body.role ?? '') as Role

  const { data: workspace } = await service.from('workspaces').select('id').eq('id', id).maybeSingle()
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })

  const adminCount = async () => (await service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', id).eq('role', 'workspace_admin')).count ?? 0

  if (action === 'add') {
    const email = String(body.email ?? '').trim().toLowerCase()
    if (!email || !WORKSPACE_ROLES.includes(role)) return NextResponse.json({ error: 'Enter an email and choose a role.' }, { status: 400 })
    const target = (await listAllAuthUsers(service)).find((candidate) => candidate.email?.toLowerCase() === email)
    if (!target) return NextResponse.json({ error: 'No account exists for that email. Onboard them from Workspaces > New workspace first.' }, { status: 404 })
    const { error } = await service.from('workspace_members').upsert({ workspace_id: id, user_id: target.id, role }, { onConflict: 'workspace_id,user_id' })
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, workspaceId: id, eventType: 'admin_member_added', metadata: { email, role } })
    return NextResponse.json({ ok: true })
  }

  const userId = String(body.userId ?? '')
  const { data: member } = await service.from('workspace_members').select('role').eq('workspace_id', id).eq('user_id', userId).maybeSingle()
  if (!member) return NextResponse.json({ error: 'Member not found in this workspace.' }, { status: 404 })

  if (action === 'role') {
    if (!WORKSPACE_ROLES.includes(role)) return NextResponse.json({ error: 'Choose a valid role.' }, { status: 400 })
    if (member.role === 'workspace_admin' && role !== 'workspace_admin' && (await adminCount()) <= 1) return NextResponse.json({ error: 'Every workspace needs at least one Workspace Admin. Promote someone else first.' }, { status: 409 })
    const { error } = await service.from('workspace_members').update({ role }).eq('workspace_id', id).eq('user_id', userId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, workspaceId: id, eventType: 'admin_member_role_changed', metadata: { userId, from: member.role, to: role } })
    return NextResponse.json({ ok: true })
  }

  if (action === 'remove') {
    if (member.role === 'workspace_admin' && (await adminCount()) <= 1) return NextResponse.json({ error: 'You cannot remove the only Workspace Admin.' }, { status: 409 })
    const { error } = await service.from('workspace_members').delete().eq('workspace_id', id).eq('user_id', userId)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    await recordAuditEvent(service, { actorId: user.id, workspaceId: id, eventType: 'admin_member_removed', metadata: { userId, role: member.role } })
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
