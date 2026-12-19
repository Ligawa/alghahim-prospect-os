import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { SLACK_TOKEN_URL, isSlackMissingTable, pickDefaultSlackChannel, slackConfigured, slackRedirectUri } from '@/lib/slack-integration'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { encryptSmtpPassword } from '@/lib/smtp-crypto'
import { originOf, verifyState } from '@/lib/marketing'
export async function GET(request: Request) {
  const origin = originOf(request)
  const done = (s: string, d?: string) => NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', slack: s, ...(d ? { detail: d } : {}) })}`)
  const q = new URL(request.url).searchParams
  if (q.get('error')) return done('error', 'Slack access was not granted.')
  if (!slackConfigured()) return done('setup_required', 'Add SLACK_CLIENT_ID and SLACK_CLIENT_SECRET in Vercel, then redeploy.')
  const state = verifyState(q.get('state')); const code = q.get('code')
  if (!state || state.p !== 'slack' || !code) return done('error', 'The connection request expired. Please try again.')
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || user.id !== state.u) return done('error', 'This connection was started by a different user.')
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', state.w).eq('user_id', user.id).maybeSingle()
  if (!membership) return done('error', 'You do not have access to this workspace.')
  try {
    const token = await fetch(SLACK_TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: process.env.SLACK_CLIENT_ID!, client_secret: process.env.SLACK_CLIENT_SECRET!, redirect_uri: slackRedirectUri(origin) }) }).then((r) => r.json())
    if (!token.ok || !token.access_token) return done('error', `Slack did not connect (${token.error ?? 'unknown error'}).`)
    // Auto-select #prospect-os as the alert channel when present.
    const channelList = await fetch('https://slack.com/api/conversations.list?types=public_channel,private_channel&limit=200&exclude_archived=true', {
      headers: { Authorization: `Bearer ${token.access_token}` },
    }).then((r) => r.json()).catch(() => null)
    const defaultChannel = channelList?.ok ? pickDefaultSlackChannel(channelList.channels) : null
    const { error } = await service.from('workspace_slack_connections').upsert({
      workspace_id: state.w, connected_by: user.id, team_id: String(token.team?.id ?? ''),
      team_name: token.team?.name ? String(token.team.name) : null,
      bot_user_id: token.bot_user_id ? String(token.bot_user_id) : null,
      access_token_encrypted: encryptSmtpPassword(String(token.access_token)),
      scopes: String(token.scope ?? '').split(',').filter(Boolean), updated_at: new Date().toISOString(),
      ...(defaultChannel ? { channel_id: defaultChannel.id, channel_name: defaultChannel.name } : {}),
    }, { onConflict: 'workspace_id' })
    if (error) return done(isSlackMissingTable(error) ? 'migration_required' : 'error', isSlackMissingTable(error) ? 'Apply migration 202612110014_workspace_slack_connections.sql, then reconnect.' : 'The connection could not be saved.')
    await recordAuditEvent(service, { workspaceId: state.w, actorId: user.id, eventType: 'slack_connected', metadata: { team: token.team?.name ?? null } })
    return done('connected')
  } catch { return done('error', 'The connection could not be completed.') }
}
