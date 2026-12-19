/** Slack alerts (Wilson, 11 Dec 2026): workspace connects own Slack, picks channel. */
export const SLACK_BOT_SCOPES = ['chat:write', 'channels:read', 'groups:read'] as const
export const SLACK_AUTH_URL = 'https://slack.com/oauth/v2/authorize'
export const SLACK_TOKEN_URL = 'https://slack.com/api/oauth.v2.access'
export const SLACK_CALLBACK_PATH = '/api/integrations/slack/callback'
export const SLACK_ALERT_TYPES = ['lead', 'booking', 'payment', 'ticket'] as const
export type SlackAlertType = (typeof SLACK_ALERT_TYPES)[number]
export type SlackAlerts = Record<SlackAlertType, boolean>
export const DEFAULT_SLACK_ALERTS: SlackAlerts = { lead: true, booking: true, payment: true, ticket: true }

export function slackConfigured(env: Record<string, string | undefined> = process.env) {
  return Boolean(env.SLACK_CLIENT_ID && env.SLACK_CLIENT_SECRET)
}
export function slackSigningConfigured(env: Record<string, string | undefined> = process.env) {
  return Boolean(env.SLACK_SIGNING_SECRET)
}
export function slackSetupMessage(env: Record<string, string | undefined> = process.env) {
  return slackConfigured(env) ? null
    : 'Slack is setup-required: add SLACK_CLIENT_ID and SLACK_CLIENT_SECRET in Vercel (Production, Preview, Development), then redeploy.'
}
export function slackWarningMessage(env: Record<string, string | undefined> = process.env) {
  return slackConfigured(env) && !slackSigningConfigured(env)
    ? 'SLACK_SIGNING_SECRET is not set — connecting, channel choice and test alerts still work; add it in Vercel to enable verified Slack webhooks.'
    : null
}
export function slackRedirectUri(origin: string) { return `${origin.replace(/\/$/, '')}${SLACK_CALLBACK_PATH}` }
export function slackAuthUrl(input: { clientId: string; origin: string; state: string }) {
  const p = new URLSearchParams({ client_id: input.clientId, scope: SLACK_BOT_SCOPES.join(','), redirect_uri: slackRedirectUri(input.origin), state: input.state })
  return `${SLACK_AUTH_URL}?${p}`
}
export function normalizeAlerts(value: unknown): SlackAlerts {
  const v = (value ?? {}) as Record<string, unknown>
  return { lead: v.lead !== false, booking: v.booking !== false, payment: v.payment !== false, ticket: v.ticket !== false }
}
export function slackAlertText(type: SlackAlertType | 'test', detail: string) {
  const label = { lead: 'New lead/prospect', booking: 'New booking', payment: 'Payment received', ticket: 'New support ticket/chat', test: 'Test alert' }[type]
  return `:bell: *Prospect OS — ${label}*\n${detail}`.slice(0, 3000)
}
export type SlackRow = { team_id: string; team_name: string | null; channel_id: string | null; channel_name: string | null; scopes: string[] | null; alerts: unknown; created_at: string } | null
export function summarizeSlack(input: { configured: boolean; row: SlackRow; origin: string; migrationRequired?: boolean; signingConfigured?: boolean }) {
  const base = { configured: input.configured, setupMessage: input.configured ? null : slackSetupMessage({}), warningMessage: input.configured && input.signingConfigured === false ? slackWarningMessage({ SLACK_CLIENT_ID: 'x', SLACK_CLIENT_SECRET: 'x' }) : null, redirectUri: slackRedirectUri(input.origin), alerts: normalizeAlerts(input.row?.alerts) }
  if (!input.configured) return { ...base, status: 'setup_required' as const, teamName: null, channelId: null, channelName: null }
  if (input.migrationRequired) return { ...base, status: 'migration_required' as const, setupMessage: 'Apply migration 202612110014_workspace_slack_connections.sql, then reconnect.', teamName: null, channelId: null, channelName: null }
  if (!input.row) return { ...base, status: 'not_connected' as const, teamName: null, channelId: null, channelName: null }
  return { ...base, status: 'connected' as const, teamName: input.row.team_name, channelId: input.row.channel_id, channelName: input.row.channel_name }
}
export function isSlackMissingTable(error: { code?: string; message?: string } | null | undefined) {
  return Boolean(error && (error.code === '42P01' || error.code === 'PGRST205' || /workspace_slack_connections/.test(error.message ?? '')))
}

/** Default alert channel on connect: #prospect-os when it exists, so a
 * reconnected workspace is configured without a manual channel pick
 * (verification 19 Dec: connected workspace had no channel selected,
 * so no app-bot alert had ever posted). User can change it in Settings. */
export function pickDefaultSlackChannel(channels: { id: string; name: string }[] | null | undefined) {
  return (channels ?? []).find((c) => c.name === 'prospect-os') ?? null
}
