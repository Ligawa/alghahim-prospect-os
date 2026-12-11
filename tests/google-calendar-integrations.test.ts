import { existsSync, readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  GOOGLE_USER_SCOPES, calendarEventPayload, driveListUrl, gmailRawMessage, googleAuthUrl,
  googleConfigured, googleRedirectUri, googleSetupMessage, signGoogleState, summarizeGoogle,
  validateCalendarEvent, validateGmailSend, verifyGoogleState,
} from '@/lib/google-integration'
import { OUTLOOK_USER_SCOPES, outlookAuthUrl, outlookConfigured, outlookEventPayload } from '@/lib/outlook-integration'
import {
  busyMinuteRangesForNairobiDate, findConflicts, parseIcalEvents, slotBlockedByBusy, validateIcalFeedUrl,
} from '@/lib/calendar-sync'
import { gmailReceivingStatus } from '@/lib/gmail-reply-detection'
import { openBookingSlots } from '@/lib/booking-pages'

const origin = 'https://prospect.alghahim.co.ke'
const restricted = ['gmail.' + 'readonly', 'gmail.' + 'modify', 'gmail.' + 'metadata', 'mail.google.com']

describe('per-user Google connect', () => {
  it('requests send-only Gmail, drive.file, calendar.events — no restricted scopes', () => {
    expect([...GOOGLE_USER_SCOPES]).toEqual([
      'openid', 'email', 'profile',
      'https://www.googleapis.com/auth/drive.file',
      'https://www.googleapis.com/auth/calendar.events',
      'https://www.googleapis.com/auth/gmail.send',
    ])
    const url = new URL(googleAuthUrl({ clientId: 'abc', origin, state: 's' }))
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/api/integrations/google/callback`)
    expect(url.searchParams.get('access_type')).toBe('offline')
    expect(googleRedirectUri(origin)).toBe(`${origin}/api/integrations/google/callback`)
    for (const scope of restricted) expect(url.searchParams.get('scope')).not.toContain(scope)
  })

  it('setup-required without env; legacy GOOGLE_OAUTH_* fallback', () => {
    expect(googleConfigured({})).toBe(false)
    expect(googleSetupMessage({})).toMatch(/GOOGLE_CLIENT_ID/)
    expect(googleConfigured({ GOOGLE_CLIENT_ID: 'x', GOOGLE_CLIENT_SECRET: 'y' })).toBe(true)
    expect(googleConfigured({ GOOGLE_OAUTH_CLIENT_ID: 'x', GOOGLE_OAUTH_CLIENT_SECRET: 'y' })).toBe(true)
    const status = summarizeGoogle({ configured: false, row: null, origin })
    expect(status.status).toBe('setup_required')
    expect(JSON.stringify(status)).not.toMatch(/token_encrypted|access_token/i)
  })

  it('status transitions incl. refresh-token renewal', () => {
    const row = { external_id: '1', display_name: 'Wilson', email: 'w@example.com', picture_url: null, token_expires_at: '2020-01-01T00:00:00Z', scopes: [], created_at: '2026-12-11T00:00:00Z', updated_at: '2026-12-11T00:00:00Z' }
    expect(summarizeGoogle({ configured: true, row: null, origin }).status).toBe('not_connected')
    expect(summarizeGoogle({ configured: true, row, origin }).status).toBe('expired')
    expect(summarizeGoogle({ configured: true, row, origin, hasRefreshToken: true }).status).toBe('connected')
    expect(summarizeGoogle({ configured: true, row: null, origin, migrationRequired: true }).status).toBe('migration_required')
  })

  it('signed state round-trips and rejects tampering', () => {
    const state = signGoogleState({ w: 'ws1', u: 'u1' })
    expect(verifyGoogleState(state)).toMatchObject({ w: 'ws1', u: 'u1', p: 'google' })
    expect(verifyGoogleState(state.replace(/.$/, 'x'))).toBeNull()
    expect(verifyGoogleState(null)).toBeNull()
  })

  it('gmail send + calendar create require exact confirmation', () => {
    expect(validateGmailSend({ to: 'a@b.co', subject: 'Hi', text: 'Hello', confirmed: false }).ok).toBe(false)
    expect(validateGmailSend({ to: 'bad', subject: 'Hi', text: 'Hello', confirmed: true }).ok).toBe(false)
    expect(validateGmailSend({ to: 'a@b.co', subject: 'Hi\nBcc: x@y.z', text: 'Hello', confirmed: true }).ok).toBe(false)
    const ok = validateGmailSend({ to: 'a@b.co', subject: 'Hi', text: 'Hello', confirmed: true })
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      const raw = Buffer.from(gmailRawMessage(ok), 'base64url').toString('utf8')
      expect(raw).toContain('To: a@b.co')
      expect(raw).toContain('Hello')
    }
    expect(validateCalendarEvent({ title: 'Demo', start: '2026-12-14T09:00:00Z', end: '2026-12-14T08:00:00Z', confirmed: true }).ok).toBe(false)
    const event = validateCalendarEvent({ title: 'Demo', start: '2026-12-14T09:00:00Z', end: '2026-12-14T09:30:00Z', confirmed: true, attendees: ['a@b.co', 'bad'] })
    expect(event.ok).toBe(true)
    if (event.ok) {
      expect(event.attendees).toEqual(['a@b.co'])
      expect(calendarEventPayload(event).summary).toBe('Demo')
      expect(outlookEventPayload(event).start.timeZone).toBe('UTC')
    }
    expect(driveListUrl("o'clock")).toContain('drive')
  })

  it('gmail receiving gated setup_required, scope not requested', () => {
    const status = gmailReceivingStatus()
    expect(status.status).toBe('setup_required')
    expect(status.scopeRequested).toBe(false)
    expect(status.message).toMatch(/CASA/)
  })
})

describe('Outlook calendar + iCal feeds', () => {
  it('microsoft calendar + mail send scopes', () => {
    expect([...OUTLOOK_USER_SCOPES]).toContain('Calendars.ReadWrite')
    expect([...OUTLOOK_USER_SCOPES]).toContain('Mail.Send')
    const url = new URL(outlookAuthUrl({ clientId: 'abc', origin, state: 's' }))
    expect(url.searchParams.get('redirect_uri')).toBe(`${origin}/api/integrations/microsoft/callback`)
    expect(outlookConfigured({ MICROSOFT_CLIENT_ID: 'x', MICROSOFT_CLIENT_SECRET: 'y' })).toBe(true)
    expect(outlookConfigured({})).toBe(false)
  })

  it('parses iCal UTC, TZID, all-day and floating events', () => {
    const ics = [
      'BEGIN:VCALENDAR',
      'BEGIN:VEVENT', 'UID:1', 'SUMMARY:UTC meeting', 'DTSTART:20261214T060000Z', 'DTEND:20261214T063000Z', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:2', 'SUMMARY:Nairobi meeting', 'DTSTART;TZID=Africa/Nairobi:20261214T090000', 'DTEND;TZID=Africa/Nairobi:20261214T100000', 'END:VEVENT',
      'BEGIN:VEVENT', 'UID:3', 'SUMMARY:Holiday', 'DTSTART;VALUE=DATE:20261225', 'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n')
    const events = parseIcalEvents(ics)
    expect(events).toHaveLength(3)
    expect(events[0].start).toBe('2026-12-14T06:00:00.000Z')
    expect(events[1].start).toBe('2026-12-14T06:00:00.000Z')
    expect(events[2].end).toBe('2026-12-26T00:00:00.000Z')
  })

  it('feed URL SSRF guard', () => {
    expect(validateIcalFeedUrl('webcal://calendar.google.com/calendar/ical/x/basic.ics').ok).toBe(true)
    expect(validateIcalFeedUrl('http://example.com/feed.ics').ok).toBe(false)
    expect(validateIcalFeedUrl('https://localhost/feed.ics').ok).toBe(false)
    expect(validateIcalFeedUrl('https://192.168.1.1/feed.ics').ok).toBe(false)
    expect(validateIcalFeedUrl('https://169.254.169.254/latest/meta-data').ok).toBe(false)
  })
})

describe('booking conflict check', () => {
  it('busy intervals block Nairobi slots', () => {
    // 06:00-07:00 UTC = 09:00-10:00 Nairobi on 2026-12-14 (Monday).
    const busy = [{ start: '2026-12-14T06:00:00Z', end: '2026-12-14T07:00:00Z', source: 'google' as const }]
    const ranges = busyMinuteRangesForNairobiDate(busy, '2026-12-14')
    expect(ranges).toEqual([{ from: 540, to: 600 }])
    expect(slotBlockedByBusy(540, 30, ranges)).toBe(true)
    expect(slotBlockedByBusy(600, 30, ranges)).toBe(false)
    expect(findConflicts(busy, '2026-12-14T06:30:00Z', '2026-12-14T07:30:00Z')).toHaveLength(1)
    expect(findConflicts(busy, '2026-12-14T07:00:00Z', '2026-12-14T08:00:00Z')).toHaveLength(0)

    const page = {
      availability: { windows: { mon: [['09:00', '12:00']] as [string, string][] }, blocked_dates: [] },
      duration_minutes: 30, buffer_minutes: 0,
    }
    const now = Date.parse('2026-12-11T00:00:00Z')
    expect(openBookingSlots(page, '2026-12-14', [], now)).toContain('09:00')
    const withBusy = openBookingSlots(page, '2026-12-14', [], now, ranges)
    expect(withBusy).not.toContain('09:00')
    expect(withBusy).not.toContain('09:30')
    expect(withBusy).toContain('10:00')
  })

  it('tokens encrypted server-only; migration RLS service-role', () => {
    const callback = readFileSync('app/api/integrations/google/callback/route.ts', 'utf8')
    expect(callback).toMatch(/access_token_encrypted: encryptSmtpPassword/)
    const status = readFileSync('app/api/integrations/google/route.ts', 'utf8')
    expect(status).not.toMatch(/access_token_encrypted: /)
    const migration = readFileSync('supabase/migrations/202612110013_user_google_connections.sql', 'utf8')
    for (const table of ['user_google_connections', 'user_outlook_connections', 'user_ical_feeds', 'gmail_reply_watches']) {
      expect(migration).toContain(`create table if not exists public.${table}`)
      expect(migration).toContain(`alter table public.${table} enable row level security`)
      expect(migration).toContain(`revoke all on public.${table} from anon, authenticated`)
      expect(migration).toContain(`grant all on public.${table} to service_role`)
    }
    // No restricted Gmail scope anywhere in the new integration code.
    for (const file of [
      'lib/google-integration.ts', 'lib/gmail-reply-detection.ts', 'lib/integration-server.ts',
      'app/api/integrations/google/callback/route.ts', 'app/api/integrations/google/gmail/send/route.ts',
    ]) {
      const source = readFileSync(file, 'utf8')
      for (const scope of restricted) expect(source, file).not.toContain(scope)
    }
  })

  it('Google connect UI removed (Wilson 11 Dec: not verified); backend dormant, iCal remains', () => {
    expect(existsSync('components/google-integration.tsx')).toBe(false)
    expect(existsSync('components/account-connections.tsx')).toBe(false)
    for (const file of ['components/workspace-settings.tsx','components/email-integration-workspace.tsx','components/documents-workspace.tsx','components/calendar-integrations.tsx','components/media-manager.tsx']) {
      const source = readFileSync(file, 'utf8')
      expect(source, file).not.toMatch(/Connect Google|Google Drive|Gmail|integrations\/google\/connect/)
    }
    expect(readFileSync('components/calendar-integrations.tsx','utf8')).toContain('iCalendar feeds')
    expect(existsSync('app/api/integrations/google/callback/route.ts')).toBe(true)
  })
})
