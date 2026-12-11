import crypto from 'node:crypto'
/**
 * Calendar sync helpers (Wilson, 11 Dec 2026): busy-interval maths and
 * iCal feed parsing shared by Google, Outlook and iCal subscriptions.
 * Booking slots are Africa/Nairobi wall-clock; busy intervals are UTC.
 */
export type BusyInterval = { start: string; end: string; source: 'google' | 'outlook' | 'ical'; title?: string }

export function intervalsOverlap(aStart: number, aEnd: number, bStart: number, bEnd: number) {
  return aStart < bEnd && bStart < aEnd
}

export function findConflicts(busy: BusyInterval[], startIso: string, endIso: string): BusyInterval[] {
  const start = Date.parse(startIso); const end = Date.parse(endIso)
  if (!Number.isFinite(start) || !Number.isFinite(end)) return []
  return busy.filter((b) => intervalsOverlap(start, end, Date.parse(b.start), Date.parse(b.end)))
}

/** Minutes-from-midnight ranges (Nairobi) that busy intervals block on a date. */
export function busyMinuteRangesForNairobiDate(busy: BusyInterval[], date: string): { from: number; to: number }[] {
  // Nairobi is UTC+3 year-round (no DST).
  const dayStartUtc = Date.parse(`${date}T00:00:00+03:00`)
  const dayEndUtc = dayStartUtc + 24 * 60 * 60 * 1000
  const ranges: { from: number; to: number }[] = []
  for (const b of busy) {
    const s = Date.parse(b.start); const e = Date.parse(b.end)
    if (!Number.isFinite(s) || !Number.isFinite(e) || !intervalsOverlap(dayStartUtc, dayEndUtc, s, e)) continue
    ranges.push({
      from: Math.max(0, Math.floor((s - dayStartUtc) / 60000)),
      to: Math.min(24 * 60, Math.ceil((e - dayStartUtc) / 60000)),
    })
  }
  return ranges
}

export function slotBlockedByBusy(startMinute: number, occupiedMinutes: number, ranges: { from: number; to: number }[]) {
  return ranges.some((r) => intervalsOverlap(startMinute, startMinute + occupiedMinutes, r.from, r.to))
}

/* ---------------- iCal feed parsing ---------------- */

function unfoldIcs(text: string) {
  return text.replace(/\r\n[ \t]/g, '').replace(/\n[ \t]/g, '')
}

function parseIcsDate(value: string, params: string): string | null {
  const v = value.trim()
  // All-day: 20261212
  if (/^\d{8}$/.test(v)) {
    return new Date(Date.UTC(+v.slice(0, 4), +v.slice(4, 6) - 1, +v.slice(6, 8))).toISOString()
  }
  const m = v.match(/^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/)
  if (!m) return null
  const [, y, mo, d, h, mi, s, z] = m
  if (z) return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)).toISOString()
  const tzid = params.match(/TZID=([^;:]+)/)?.[1]
  if (tzid) {
    // Resolve the wall-clock time in the named zone via Intl round-trip.
    const guess = Date.UTC(+y, +mo - 1, +d, +h, +mi, +s)
    try {
      const parts = new Intl.DateTimeFormat('en-US', {
        timeZone: tzid, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
      }).formatToParts(new Date(guess))
      const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0)
      const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'))
      return new Date(guess - (asUtc - guess)).toISOString()
    } catch { /* fall through to Nairobi */ }
  }
  // Floating time: treat as Africa/Nairobi (Prospect OS home zone).
  return new Date(Date.parse(`${y}-${mo}-${d}T${h}:${mi}:${s}+03:00`)).toISOString()
}

export type IcalEvent = { uid: string | null; title: string; start: string; end: string }

export function parseIcalEvents(text: string, limit = 500): IcalEvent[] {
  const events: IcalEvent[] = []
  const blocks = unfoldIcs(text).split('BEGIN:VEVENT').slice(1)
  for (const block of blocks) {
    if (events.length >= limit) break
    const body = block.split('END:VEVENT')[0]
    const field = (name: string) => {
      const match = body.match(new RegExp(`^${name}([^:\\r\\n]*):(.*)$`, 'm'))
      return match ? { params: match[1], value: match[2].trim() } : null
    }
    const startField = field('DTSTART')
    if (!startField) continue
    const start = parseIcsDate(startField.value, startField.params)
    if (!start) continue
    const endField = field('DTEND')
    let end = endField ? parseIcsDate(endField.value, endField.params) : null
    if (!end) {
      const allDay = /^\d{8}$/.test(startField.value.trim())
      end = new Date(Date.parse(start) + (allDay ? 24 * 60 : 60) * 60000).toISOString()
    }
    if (Date.parse(end) <= Date.parse(start)) continue
    events.push({
      uid: field('UID')?.value ?? null,
      title: (field('SUMMARY')?.value ?? 'Busy').replace(/\\,/g, ',').replace(/\\n/g, ' ').slice(0, 200),
      start, end,
    })
    // Note: RRULE recurrences are not expanded; the first occurrence is
    // honoured. Google/Outlook OAuth calendars expand recurrences natively.
  }
  return events
}

export function icalBusyInWindow(events: IcalEvent[], fromIso: string, toIso: string): BusyInterval[] {
  return findConflicts(events.map((e) => ({ start: e.start, end: e.end, source: 'ical' as const, title: e.title })), fromIso, toIso)
}

/** SSRF guard for user-supplied feed URLs: https only, no private hosts. */
export function validateIcalFeedUrl(raw: unknown): { ok: true; url: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) return { ok: false, error: 'Paste your calendar feed URL.' }
  let url: URL
  try { url = new URL(raw.trim().replace(/^webcal:/i, 'https:')) } catch { return { ok: false, error: 'That feed URL is not valid.' } }
  if (url.protocol !== 'https:') return { ok: false, error: 'Feed URL must start with https:// (or webcal://).' }
  const host = url.hostname.toLowerCase()
  if (host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return { ok: false, error: 'That feed host is not allowed.' }
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
    const [a, b] = host.split('.').map(Number)
    if (a === 10 || a === 127 || a === 0 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 169 && b === 254)) {
      return { ok: false, error: 'That feed host is not allowed.' }
    }
  }
  if (host.includes(':')) return { ok: false, error: 'That feed host is not allowed.' }
  return { ok: true, url: url.toString() }
}

/* ---------------- iCal export (subscribe to Prospect OS) ---------------- */
const icsKey = crypto.createHash('sha256')
  .update(`ical-export:${process.env.SUPABASE_SECRET_KEY ?? process.env.SUPABASE_JWT_SECRET ?? 'development-only-key'}`).digest()
export function signIcalExportToken(payload: { w: string; u: string }) {
  const body = Buffer.from(JSON.stringify({ ...payload, p: 'ical', exp: Date.now() + 365 * 24 * 3600 * 1000 })).toString('base64url')
  return `${body}.${crypto.createHmac('sha256', icsKey).update(body).digest('base64url')}`
}
export function verifyIcalExportToken(value: string | null): { w: string; u: string } | null {
  if (!value) return null
  const [body, signature] = value.split('.')
  if (!body || !signature) return null
  const expected = crypto.createHmac('sha256', icsKey).update(body).digest()
  const actual = Buffer.from(signature, 'base64url')
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return null
  try {
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'))
    return payload.p === 'ical' && payload.exp > Date.now() ? { w: payload.w, u: payload.u } : null
  } catch { return null }
}
const icsEscape = (v: string) => v.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\n/g, '\\n')
const icsDate = (iso: string) => new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
export function buildIcsFeed(events: { id: string; title: string; start: string; end: string; description?: string }[], name = 'Prospect OS bookings') {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Alghahim Africa//Prospect OS//EN', `X-WR-CALNAME:${icsEscape(name)}`]
  for (const e of events) lines.push('BEGIN:VEVENT', `UID:${e.id}@prospect.alghahim.co.ke`, `DTSTAMP:${icsDate(new Date().toISOString())}`,
    `DTSTART:${icsDate(e.start)}`, `DTEND:${icsDate(e.end)}`, `SUMMARY:${icsEscape(e.title)}`,
    ...(e.description ? [`DESCRIPTION:${icsEscape(e.description)}`] : []), 'END:VEVENT')
  lines.push('END:VCALENDAR')
  return lines.join('\r\n') + '\r\n'
}
