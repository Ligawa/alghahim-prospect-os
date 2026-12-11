import { NextResponse } from 'next/server'
import { authorizeSlackUser, slackApi } from '@/lib/slack-server'
import { slackAlertText } from '@/lib/slack-integration'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeSlackUser(workspaceId)
  if ('response' in auth) return auth.response
  const { data } = await auth.service.from('workspace_slack_connections').select('access_token_encrypted, channel_id').eq('workspace_id', workspaceId!).maybeSingle()
  if (!data) return NextResponse.json({ error: 'Connect Slack first.' }, { status: 400 })
  if (!data.channel_id) return NextResponse.json({ error: 'Choose an alert channel first.' }, { status: 400 })
  const res = await slackApi(decryptSmtpPassword(data.access_token_encrypted), 'chat.postMessage', { channel: data.channel_id, text: slackAlertText('test', 'Slack alerts are working for this workspace. Invite the Prospect OS app to private channels if a post fails.') })
  if (!res.ok) return NextResponse.json({ error: `Slack rejected the test (${res.error ?? 'unknown'}). For private channels, invite the app first: /invite @Prospect OS` }, { status: 502 })
  return NextResponse.json({ ok: true })
}
