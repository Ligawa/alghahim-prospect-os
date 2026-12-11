import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { GOOGLE_REVOKE_URL, googleConfigured, isMissingGoogleTableError, summarizeGoogle } from '@/lib/google-integration'
import { gmailReceivingStatus } from '@/lib/gmail-reply-detection'
import { CONNECTION_ROW_COLUMNS, authorizeWorkspaceMember } from '@/lib/integration-server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const { data: row, error } = await auth.service.from('user_google_connections')
    .select(`${CONNECTION_ROW_COLUMNS}, refresh_token_encrypted`)
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id).maybeSingle()
  const { refresh_token_encrypted, ...safeRow } = row ?? {}
  return NextResponse.json({
    ...summarizeGoogle({
      configured: googleConfigured(), row: row ? safeRow as never : null, origin: originOf(request),
      migrationRequired: isMissingGoogleTableError(error), hasRefreshToken: Boolean(refresh_token_encrypted),
    }),
    gmailReceiving: gmailReceivingStatus(),
  })
}

export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const { data: row } = await auth.service.from('user_google_connections')
    .select('access_token_encrypted, refresh_token_encrypted')
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id).maybeSingle()
  if (row) {
    // Best-effort revoke at Google; local delete proceeds regardless.
    try {
      const token = decryptSmtpPassword(row.refresh_token_encrypted ?? row.access_token_encrypted)
      await fetch(GOOGLE_REVOKE_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ token }),
      })
    } catch { /* already invalid */ }
  }
  const { error } = await auth.service.from('user_google_connections').delete()
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id)
  if (error) return NextResponse.json({ error: 'Google could not be disconnected.' }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'google_disconnected', metadata: { scope: 'per_user' } })
  return NextResponse.json({ ok: true, status: 'not_connected' })
}
