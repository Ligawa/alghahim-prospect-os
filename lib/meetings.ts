import type { SupabaseClient } from '@supabase/supabase-js'

export const MEETING_TZ = 'Africa/Nairobi'
const EAT_OFFSET = '+03:00'
const HOUR_MS = 60 * 60 * 1000
const DAY_MS = 24 * HOUR_MS
const MIN_LEAD_MS = 2 * HOUR_MS
const MAX_DAYS_AHEAD = 30

export const MEETING_MINUTES = 30
export const SLOT_TIMES = ['09:00', '09:30', '10:00', '10:30', '11:00', '11:30', '12:00', '12:30', '14:00', '14:30', '15:00', '15:30', '16:00', '16:30']

export const MEETING_TYPES = {
  product_demo: 'Product demo',
  phone_call: 'Phone call',
  onboarding_session: 'Onboarding session',
  support_session: 'Support session',
} as const

export type MeetingType = keyof typeof MEETING_TYPES

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export function isMeetingType(value: unknown): value is MeetingType {
  return typeof value === 'string' && value in MEETING_TYPES
}

export function isValidDate(date: string) {
  return DATE_PATTERN.test(date) && !Number.isNaN(Date.parse(`${date}T12:00:00${EAT_OFFSET}`))
}

export function todayInNairobi(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: MEETING_TZ }).format(now)
}

export function addDays(date: string, days: number) {
  return new Date(Date.parse(`${date}T12:00:00${EAT_OFFSET}`) + days * DAY_MS).toLocaleDateString('en-CA', { timeZone: MEETING_TZ })
}

export function slotStart(date: string, time: string) {
  return new Date(`${date}T${time}:00${EAT_OFFSET}`)
}

function isWeekday(date: string) {
  const day = new Date(`${date}T12:00:00${EAT_OFFSET}`).getUTCDay()
  return day >= 1 && day <= 5
}

export function isBookable(start: Date, now = Date.now()) {
  return start.getTime() >= now + MIN_LEAD_MS && start.getTime() <= now + MAX_DAYS_AHEAD * DAY_MS
}

export function formatDay(date: string) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: MEETING_TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(`${date}T12:00:00${EAT_OFFSET}`))
}

export function formatMeetingTime(start: Date) {
  const day = new Intl.DateTimeFormat('en-GB', { timeZone: MEETING_TZ, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(start)
  const time = new Intl.DateTimeFormat('en-GB', { timeZone: MEETING_TZ, hour: '2-digit', minute: '2-digit', hour12: false }).format(start)
  return `${day} at ${time} East Africa Time`
}

export async function openSlots(service: SupabaseClient, date: string) {
  if (!isValidDate(date) || !isWeekday(date)) return []
  const dayStart = slotStart(date, '00:00')
  const dayEnd = new Date(dayStart.getTime() + DAY_MS)
  const { data } = await service
    .from('meeting_requests')
    .select('starts_at')
    .eq('status', 'confirmed')
    .gte('starts_at', dayStart.toISOString())
    .lt('starts_at', dayEnd.toISOString())
  const taken = new Set((data ?? []).map((row: { starts_at: string }) => new Date(row.starts_at).getTime()))
  return SLOT_TIMES.filter((time) => {
    const start = slotStart(date, time)
    return isBookable(start) && !taken.has(start.getTime())
  })
}

export async function nextAvailability(service: SupabaseClient, fromDate: string, limit = 3) {
  const days: { date: string; label: string; slots: string[] }[] = []
  for (let offset = 0; offset <= MAX_DAYS_AHEAD && days.length < limit; offset += 1) {
    const date = addDays(fromDate, offset)
    const slots = await openSlots(service, date)
    if (slots.length) days.push({ date, label: formatDay(date), slots })
  }
  return days
}

function escapeIcs(value: string) {
  return value.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
}

function icsStamp(date: Date) {
  return date.toISOString().replace(/[-:]|\.\d{3}/g, '')
}

export function buildIcs({ id, start, summary, description }: { id: string; start: Date; summary: string; description: string }) {
  const end = new Date(start.getTime() + MEETING_MINUTES * 60 * 1000)
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Alghahim Prospect OS//Meetings//EN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${id}@alghahim.co.ke`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsStamp(start)}`,
    `DTEND:${icsStamp(end)}`,
    `SUMMARY:${escapeIcs(summary)}`,
    `DESCRIPTION:${escapeIcs(description)}`,
    'ORGANIZER;CN=Alghahim Africa:mailto:info@alghahim.co.ke',
    'END:VEVENT',
    'END:VCALENDAR',
  ].join('\r\n')
}
