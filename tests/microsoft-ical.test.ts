import { describe, expect, it } from 'vitest'
import { OUTLOOK_USER_SCOPES, outlookAuthUrl, outlookConfigured, outlookSendMailPayload, outlookSetupMessage } from '@/lib/outlook-integration'
import { buildIcsFeed, signIcalExportToken, verifyIcalExportToken } from '@/lib/calendar-sync'

describe('microsoft connect', () => {
  it('requests calendar + mail send scopes', () => {
    expect(OUTLOOK_USER_SCOPES).toContain('Calendars.ReadWrite')
    expect(OUTLOOK_USER_SCOPES).toContain('Mail.Send')
    expect(OUTLOOK_USER_SCOPES).toContain('offline_access')
  })
  it('uses microsoft callback redirect', () => {
    const url = new URL(outlookAuthUrl({ clientId: 'id', origin: 'https://prospect.alghahim.co.ke', state: 's' }))
    expect(url.searchParams.get('redirect_uri')).toBe('https://prospect.alghahim.co.ke/api/integrations/microsoft/callback')
    expect(url.hostname).toBe('login.microsoftonline.com')
  })
  it('setup-required without env', () => {
    expect(outlookConfigured({})).toBe(false)
    expect(outlookSetupMessage({})).toContain('MICROSOFT_CLIENT_ID')
    expect(outlookConfigured({ MICROSOFT_CLIENT_ID: 'a', MICROSOFT_CLIENT_SECRET: 'b' })).toBe(true)
  })
  it('builds Graph sendMail payload', () => {
    const p = outlookSendMailPayload({ to: ['a@b.co'], subject: 'Hi', body: 'Hello' })
    expect(p.message.toRecipients[0].emailAddress.address).toBe('a@b.co')
    expect(p.saveToSentItems).toBe(true)
  })
})
describe('ical export', () => {
  it('token round-trips and rejects tampering', () => {
    const t = signIcalExportToken({ w: 'w1', u: 'u1' })
    expect(verifyIcalExportToken(t)).toEqual({ w: 'w1', u: 'u1' })
    expect(verifyIcalExportToken(t + 'x')).toBeNull()
    expect(verifyIcalExportToken(null)).toBeNull()
  })
  it('builds valid ics', () => {
    const ics = buildIcsFeed([{ id: '1', title: 'Demo, intro', start: '2026-12-14T07:00:00Z', end: '2026-12-14T07:30:00Z' }])
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('DTSTART:20261214T070000Z')
    expect(ics).toContain('SUMMARY:Demo\\, intro')
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true)
  })
})
