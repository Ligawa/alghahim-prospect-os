import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { linkedinConfigured, summarizeLinkedIn } from '@/lib/linkedin-integration'
import { authorizeLinkedInUser, findUserLinkedIn } from '@/lib/linkedin-server'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeLinkedInUser(workspaceId)
  if ('response' in auth) return auth.response
  const { row, migrationRequired } = await findUserLinkedIn(auth.service, workspaceId!, auth.user.id)
  return NextResponse.json(summarizeLinkedIn({ configured: linkedinConfigured(), row, origin: originOf(request), migrationRequired }))
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeLinkedInUser(workspaceId)
  if ('response' in auth) return auth.response
  const { error } = await auth.service.from('user_linkedin_connections').delete().eq('workspace_id', workspaceId!).eq('user_id', auth.user.id)
  if (error) return NextResponse.json({ error: 'LinkedIn could not be disconnected.' }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'linkedin_disconnected', metadata: { scope: 'per_user' } })
  return NextResponse.json({ ok: true, status: 'not_connected' })
}
