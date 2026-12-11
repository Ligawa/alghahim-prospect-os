import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { normalizeAlerts, slackConfigured, slackSigningConfigured, summarizeSlack } from '@/lib/slack-integration'
import { authorizeSlackUser, findSlack, slackApi } from '@/lib/slack-server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeSlackUser(workspaceId)
  if ('response' in auth) return auth.response
  const { row, migrationRequired } = await findSlack(auth.service, workspaceId!)
  const status = summarizeSlack({ configured: slackConfigured(), signingConfigured: slackSigningConfigured(), row, origin: originOf(request), migrationRequired })
  let channels: { id: string; name: string; isPrivate: boolean }[] = []
  if (status.status === 'connected') {
    const { data } = await auth.service.from('workspace_slack_connections').select('access_token_encrypted').eq('workspace_id', workspaceId!).maybeSingle()
    if (data) {
      const res = await slackApi(decryptSmtpPassword(data.access_token_encrypted), 'conversations.list?types=public_channel,private_channel&limit=200&exclude_archived=true').catch(() => null)
      if (res?.ok) channels = (res.channels ?? []).map((c: { id: string; name: string; is_private?: boolean }) => ({ id: c.id, name: c.name, isPrivate: Boolean(c.is_private) }))
    }
  }
  return NextResponse.json({ ...status, channels })
}
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeSlackUser(workspaceId)
  if ('response' in auth) return auth.response
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof body.channelId === 'string') { patch.channel_id = body.channelId; patch.channel_name = typeof body.channelName === 'string' ? body.channelName : null }
  if (body.alerts) patch.alerts = normalizeAlerts(body.alerts)
  const { error } = await auth.service.from('workspace_slack_connections').update(patch).eq('workspace_id', workspaceId!)
  if (error) return NextResponse.json({ error: 'Slack settings could not be saved.' }, { status: 502 })
  return NextResponse.json({ ok: true })
}
export async function DELETE(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeSlackUser(workspaceId)
  if ('response' in auth) return auth.response
  const { error } = await auth.service.from('workspace_slack_connections').delete().eq('workspace_id', workspaceId!)
  if (error) return NextResponse.json({ error: 'Slack could not be disconnected.' }, { status: 502 })
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'slack_disconnected' })
  return NextResponse.json({ ok: true, status: 'not_connected' })
}
