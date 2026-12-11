import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'
import { isSlackMissingTable, normalizeAlerts, slackAlertText, type SlackAlertType } from '@/lib/slack-integration'

export async function authorizeSlackUser(workspaceId: string | null) {
  if (!workspaceId) return { response: NextResponse.json({ error: 'Choose a workspace first.' }, { status: 400 }) }
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return { response: NextResponse.json({ error: 'Sign in required.' }, { status: 401 }) }
  const service = createServiceClient()
  const { data: membership } = await service.from('workspace_members').select('role').eq('workspace_id', workspaceId).eq('user_id', user.id).maybeSingle()
  if (!membership) return { response: NextResponse.json({ error: 'You do not have access to this workspace.' }, { status: 403 }) }
  return { user, service, role: membership.role as string }
}
export const SLACK_ROW_COLUMNS = 'team_id, team_name, channel_id, channel_name, scopes, alerts, created_at'
export async function findSlack(service: ReturnType<typeof createServiceClient>, workspaceId: string) {
  const { data, error } = await service.from('workspace_slack_connections').select(SLACK_ROW_COLUMNS).eq('workspace_id', workspaceId).maybeSingle()
  return { row: data ?? null, migrationRequired: isSlackMissingTable(error), error }
}
export async function slackApi(token: string, method: string, body?: Record<string, unknown>) {
  const r = await fetch(`https://slack.com/api/${method}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: body ? JSON.stringify(body) : undefined,
  })
  return r.json()
}
/** Best-effort alert; never breaks the originating action. */
export async function sendSlackAlert(service: ReturnType<typeof createServiceClient>, workspaceId: string, type: SlackAlertType, detail: string) {
  try {
    const { data } = await service.from('workspace_slack_connections')
      .select('access_token_encrypted, channel_id, alerts').eq('workspace_id', workspaceId).maybeSingle()
    if (!data?.channel_id || !normalizeAlerts(data.alerts)[type]) return { ok: false, skipped: true }
    const res = await slackApi(decryptSmtpPassword(data.access_token_encrypted), 'chat.postMessage', { channel: data.channel_id, text: slackAlertText(type, detail) })
    return { ok: Boolean(res.ok), error: res.error as string | undefined }
  } catch { return { ok: false } }
}
