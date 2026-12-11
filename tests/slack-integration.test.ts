import { describe, expect, it } from 'vitest'
import { normalizeAlerts, slackAuthUrl, slackConfigured, slackSigningConfigured, slackWarningMessage, slackAlertText, summarizeSlack } from '../lib/slack-integration'
describe('slack', () => {
  it('connects with client id/secret only; signing secret optional warning', () => {
    expect(slackConfigured({ SLACK_CLIENT_ID: 'a' })).toBe(false)
    expect(slackConfigured({ SLACK_CLIENT_ID: 'a', SLACK_CLIENT_SECRET: 'b' })).toBe(true)
    expect(slackSigningConfigured({})).toBe(false)
    expect(slackWarningMessage({ SLACK_CLIENT_ID: 'a', SLACK_CLIENT_SECRET: 'b' })).toContain('still work')
    expect(slackWarningMessage({ SLACK_CLIENT_ID: 'a', SLACK_CLIENT_SECRET: 'b', SLACK_SIGNING_SECRET: 'c' })).toBeNull()
    expect(summarizeSlack({ configured: true, signingConfigured: false, row: null, origin: 'https://x' })).toMatchObject({ status: 'not_connected', warningMessage: expect.stringContaining('SLACK_SIGNING_SECRET') })
  })
  it('auth url has scopes and redirect', () => {
    const u = slackAuthUrl({ clientId: 'x', origin: 'https://prospect.alghahim.co.ke/', state: 's' })
    expect(u).toContain('chat%3Awrite%2Cchannels%3Aread%2Cgroups%3Aread')
    expect(decodeURIComponent(u)).toContain('https://prospect.alghahim.co.ke/api/integrations/slack/callback')
  })
  it('alerts default on, explicit off respected', () => {
    expect(normalizeAlerts(null)).toEqual({ lead: true, booking: true, payment: true, ticket: true })
    expect(normalizeAlerts({ payment: false }).payment).toBe(false)
  })
  it('status states', () => {
    expect(summarizeSlack({ configured: false, row: null, origin: 'https://x' }).status).toBe('setup_required')
    expect(summarizeSlack({ configured: true, row: null, origin: 'https://x' }).status).toBe('not_connected')
    expect(summarizeSlack({ configured: true, row: { team_id: 'T', team_name: 'A', channel_id: 'C', channel_name: 'sales', scopes: [], alerts: {}, created_at: '' }, origin: 'https://x' }).status).toBe('connected')
  })
  it('alert text labelled', () => { expect(slackAlertText('payment', 'KES 1,499')).toContain('Payment received') })
})
