import { NextResponse } from 'next/server'
import { ADMIN_TEAM_ROLES, listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { recordAuditEvent } from '@/lib/audit'

/** Admin team management — owner (info@alghahim.co.ke) only. */
export async function GET() {
  const auth = await requireAdminApi('team')
  if ('error' in auth) return auth.error
  const { data } = await auth.service.from('admin_team_members').select('user_id, email, role, created_at').order('created_at')
  return NextResponse.json({ members: data ?? [], owner: 'info@alghahim.co.ke' })
}

export async function POST(request: Request) {
  const auth = await requireAdminApi('team')
  if ('error' in auth) return auth.error
  const body = await request.json().catch(() => ({}))
  const email = String(body.email ?? '').trim().toLowerCase()
  const role = String(body.role ?? '')
  if (!email || !(ADMIN_TEAM_ROLES as readonly string[]).includes(role)) return NextResponse.json({ error: 'Choose a valid email and admin role.' }, { status: 400 })
  const users = await listAllAuthUsers(auth.service)
  const target = users.find((user) => user.email?.toLowerCase() === email)
  if (!target) return NextResponse.json({ error: 'That email has no Prospect OS account yet. Ask them to create an account first, then add them.' }, { status: 404 })
  const { error } = await auth.service.from('admin_team_members').upsert({ user_id: target.id, email, role, added_by: auth.user.email }, { onConflict: 'user_id' })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await recordAuditEvent(auth.service, { actorId: auth.user.id, eventType: 'admin_team_member_added', metadata: { email, role } })
  return NextResponse.json({ ok: true })
}

export async function DELETE(request: Request) {
  const auth = await requireAdminApi('team')
  if ('error' in auth) return auth.error
  const body = await request.json().catch(() => ({}))
  const userId = String(body.userId ?? '')
  if (!userId) return NextResponse.json({ error: 'Choose a team member.' }, { status: 400 })
  const { error } = await auth.service.from('admin_team_members').delete().eq('user_id', userId)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  await recordAuditEvent(auth.service, { actorId: auth.user.id, eventType: 'admin_team_member_removed', metadata: { userId } })
  return NextResponse.json({ ok: true })
}
