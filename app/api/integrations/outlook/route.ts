import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { isMissingOutlookTableError, outlookConfigured, outlookRedirectUri, outlookSetupMessage } from '@/lib/outlook-integration'
import { CONNECTION_ROW_COLUMNS, authorizeWorkspaceMember } from '@/lib/integration-server'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const { data: row, error } = await auth.service.from('user_outlook_connections')
    .select(`${CONNECTION_ROW_COLUMNS}, refresh_token_encrypted`)
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id).maybeSingle()
  const configured = outlookConfigured()
  const expired = Boolean(row?.token_expires_at && new Date(row.token_expires_at).getTime() < Date.now() && !row.refresh_token_encrypted)
  return NextResponse.json({
    configured,
    setupMessage: configured
      ? (isMissingOutlookTableError(error) ? 'Apply migration 202612110013_user_google_connections.sql, then reconnect.' : null)
      : outlookSetupMessage(),
    status: !configured ? 'setup_required'
      : isMissingOutlookTableError(error) ? 'migration_required'
      : !row ? 'not_connected' : expired ? 'expired' : 'connected',
    displayName: row?.display_name ?? null,
    email: row?.email ?? null,
    redirectUri: outlookRedirectUri(originOf(request)),
  })
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const { error } = await auth.service.from('user_outlook_connections').delete()
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id)
  if (error) return NextResponse.json({ error: 'Outlook Calendar could not be disconnected.' }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'outlook_disconnected', metadata: { scope: 'per_user' } })
  return NextResponse.json({ ok: true, status: 'not_connected' })
}
