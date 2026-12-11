/**
 * Per-user meeting booking pages (Phase 3 plan §3.2) on top of the
 * existing slot/ICS machinery in lib/meetings.ts: the same four meeting
 * types, the same 2-hour minimum lead and 30-day window (`isBookable`),
 * the same ICS builder. This module adds the per-user layer the global
 * booking route lacks: availability windows, buffer, blocked dates,
 * prospect linking, timeline + preparation task, and cancellation
 * freeing the slot.
 *
 * No double-booking is enforced twice: the slot check runs inside the
 * booking write (existing booked bookings for the day are re-read and
 * the requested slot must still be open), and the migration's partial
 * unique index `meeting_bookings_page_slot_booked_idx` refuses a second
 * live booking for the same page/date/time (23505 → "just taken").
 * Cancelling sets status='cancelled', which frees the slot in both.
 */

import type { SupabaseClient } from '@supabase/supabase-js'
import { recordActivityEvent } from '@/lib/activity-events'
import {
  MEETING_TYPES,
  addDays,
  formatDay,
  isBookable,
  isMeetingType,
  isValidDate,
  slotStart,
  todayInNairobi,
  type MeetingType,
} from '@/lib/meetings'
import { linkOrCreateProspect, normaliseEmail } from '@/lib/prospect-linking'
import { busyMinuteRangesForNairobiDate, slotBlockedByBusy } from '@/lib/calendar-sync'

export const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const
export type Weekday = (typeof WEEKDAYS)[number]

export type Availability = {
  /** Per-weekday windows as ["HH:MM", "HH:MM"] pairs, Africa/Nairobi. */
  windows: Partial<Record<Weekday, [string, string][]>>
  blocked_dates: string[]
}

export type BookingPage = {
  id: string
  user_id: string
  workspace_id: string
  slug: string
  title: string
  meeting_types: string[]
  duration_minutes: number
  availability: Availability
  buffer_minutes: number
  enabled: boolean
  created_at?: string
  updated_at?: string
}

export type Booking = {
  id: string
  page_id: string
  workspace_id: string
  prospect_lead_id: string | null
  visitor_name: string
  visitor_email: string
  meeting_date: string
  meeting_time: string
  meeting_type: string
  status: string
  ics_token: string
  created_at?: string
}

export const BOOKING_PAGE_COLUMNS =
  'id, user_id, workspace_id, slug, title, meeting_types, duration_minutes, availability, buffer_minutes, enabled, created_at, updated_at'
export const BOOKING_COLUMNS =
  'id, page_id, workspace_id, prospect_lead_id, visitor_name, visitor_email, meeting_date, meeting_time, meeting_type, status, ics_token, created_at'

export const DEFAULT_AVAILABILITY: Availability = {
  windows: {
    mon: [['09:00', '17:00']],
    tue: [['09:00', '17:00']],
    wed: [['09:00', '17:00']],
    thu: [['09:00', '17:00']],
    fri: [['09:00', '17:00']],
  },
  blocked_dates: [],
}

const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function slugifyBookingTitle(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '')
  return slug.length >= 3 ? slug : `${slug}-book`.replace(/^-+/, 'book-')
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Coerce stored/user JSON into a safe Availability; invalid parts drop. */
export function parseAvailability(value: unknown): Availability {
  if (!isRecord(value)) return structuredClone(DEFAULT_AVAILABILITY)
  const windows: Availability['windows'] = {}
  if (isRecord(value.windows)) {
    for (const day of WEEKDAYS) {
      const raw = value.windows[day]
      if (!Array.isArray(raw)) continue
      const pairs = raw
        .filter((pair): pair is [string, string] =>
          Array.isArray(pair) && pair.length === 2 &&
          typeof pair[0] === 'string' && typeof pair[1] === 'string' &&
          TIME_PATTERN.test(pair[0]) && TIME_PATTERN.test(pair[1]) && pair[0] < pair[1])
        .slice(0, 4)
      if (pairs.length) windows[day] = pairs
    }
  }
  const blocked = Array.isArray(value.blocked_dates)
    ? [...new Set(value.blocked_dates.filter((date): date is string => typeof date === 'string' && isValidDate(date)))].slice(0, 366)
    : []
  return { windows, blocked_dates: blocked }
}

export type BookingPageInput = {
  slug?: unknown
  title?: unknown
  meetingTypes?: unknown
  durationMinutes?: unknown
  bufferMinutes?: unknown
  availability?: unknown
  enabled?: unknown
}

export function validateBookingPageInput(input: BookingPageInput): string | null {
  if (typeof input.title !== 'string' || !input.title.trim() || input.title.trim().length > 120) {
    return 'Give the booking page a title (up to 120 characters).'
  }
  if (typeof input.slug !== 'string' || !SLUG_PATTERN.test(input.slug)) {
    return 'The public link must be 3–64 lowercase letters, numbers or hyphens, starting and ending with a letter or number.'
  }
  if (!Array.isArray(input.meetingTypes) || input.meetingTypes.length === 0 ||
      !input.meetingTypes.every((type) => isMeetingType(type))) {
    return `Choose at least one meeting type: ${Object.values(MEETING_TYPES).join(', ')}.`
  }
  const duration = Number(input.durationMinutes)
  if (!Number.isInteger(duration) || duration < 15 || duration > 120) {
    return 'Meeting length must be between 15 and 120 minutes.'
  }
  const buffer = Number(input.bufferMinutes ?? 0)
  if (!Number.isInteger(buffer) || buffer < 0 || buffer > 240) {
    return 'Buffer must be between 0 and 240 minutes.'
  }
  if (input.availability !== undefined) {
    const availability = parseAvailability(input.availability)
    if (Object.keys(availability.windows).length === 0) {
      return 'Set at least one availability window, or visitors will see no slots.'
    }
  }
  return null
}

function weekdayOf(date: string): Weekday {
  return WEEKDAYS[new Date(`${date}T12:00:00+03:00`).getUTCDay()]
}

function minutesOf(time: string): number {
  const [hours, minutes] = time.split(':').map(Number)
  return hours * 60 + minutes
}

function timeOf(minutes: number): string {
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
}

/**
 * Candidate start times for a date from the owner's windows, stepping by
 * duration + buffer. Blocked dates and days with no window yield none.
 * Lead/window rules are applied in openBookingSlots via isBookable.
 */
export function candidateSlots(
  page: Pick<BookingPage, 'availability' | 'duration_minutes' | 'buffer_minutes'>,
  date: string,
): string[] {
  if (!isValidDate(date)) return []
  const availability = parseAvailability(page.availability)
  if (availability.blocked_dates.includes(date)) return []
  const windows = availability.windows[weekdayOf(date)] ?? []
  const step = page.duration_minutes + page.buffer_minutes
  const slots = new Set<string>()
  for (const [from, to] of windows) {
    for (let start = minutesOf(from); start + page.duration_minutes <= minutesOf(to); start += step) {
      slots.add(timeOf(start))
    }
  }
  return [...slots].sort()
}

/**
 * Open slots: candidates that satisfy the 2-hour lead / 30-day window
 * and do not collide with a live booking. A booking occupies
 * [start, start + duration + buffer); a candidate is blocked when its
 * own occupied interval overlaps a booking's — so the buffer is kept on
 * both sides, and a cancelled booking (absent from `bookedTimes`)
 * frees its slot.
 */
export function openBookingSlots(
  page: Pick<BookingPage, 'availability' | 'duration_minutes' | 'buffer_minutes'>,
  date: string,
  bookedTimes: string[],
  now = Date.now(),
  externalBusyRanges: { from: number; to: number }[] = [],
): string[] {
  const occupied = page.duration_minutes + page.buffer_minutes
  const booked = bookedTimes.map(minutesOf)
  return candidateSlots(page, date).filter((time) => {
    if (!isBookable(slotStart(date, time), now)) return false
    const start = minutesOf(time)
    if (slotBlockedByBusy(start, occupied, externalBusyRanges)) return false
    return !booked.some((bookedStart) => start < bookedStart + occupied && bookedStart < start + occupied)
  })
}

/**
 * Busy ranges from calendars the page owner connected (Google, Outlook,
 * iCal feeds). Fail-open: calendar outages never break public booking.
 */
export async function externalBusyRangesForDate(
  service: SupabaseClient,
  page: Pick<BookingPage, 'workspace_id' | 'user_id'>,
  date: string,
): Promise<{ from: number; to: number }[]> {
  try {
    const { externalBusyIntervals } = await import('@/lib/integration-server')
    const from = new Date(Date.parse(`${date}T00:00:00+03:00`)).toISOString()
    const to = new Date(Date.parse(`${date}T00:00:00+03:00`) + 86400000).toISOString()
    const busy = await externalBusyIntervals(
      service as Parameters<typeof externalBusyIntervals>[0], page.workspace_id, page.user_id, from, to,
    )
    return busyMinuteRangesForNairobiDate(busy, date)
  } catch (reason) {
    console.error('[booking-pages] external calendar check failed (fail-open)', reason)
    return []
  }
}

export async function bookedTimesForDate(
  service: SupabaseClient,
  pageId: string,
  date: string,
): Promise<string[]> {
  const { data, error } = await service
    .from('meeting_bookings')
    .select('meeting_time')
    .eq('page_id', pageId)
    .eq('meeting_date', date)
    .eq('status', 'booked')
  if (error) throw error
  return (data ?? []).map((row: { meeting_time: string }) => String(row.meeting_time).slice(0, 5))
}

export async function nextBookingAvailability(
  service: SupabaseClient,
  page: BookingPage,
  fromDate: string,
  limit = 5,
  now = Date.now(),
): Promise<{ date: string; label: string; slots: string[] }[]> {
  const days: { date: string; label: string; slots: string[] }[] = []
  for (let offset = 0; offset <= 30 && days.length < limit; offset += 1) {
    const date = addDays(fromDate, offset)
    const slots = openBookingSlots(
      page, date, await bookedTimesForDate(service, page.id, date), now,
      await externalBusyRangesForDate(service, page, date),
    )
    if (slots.length) days.push({ date, label: formatDay(date), slots })
  }
  return days
}

export type CreateBookingInput = {
  date: string
  time: string
  meetingType: MeetingType
  name: string
  email: string
  phone?: string | null
  company?: string | null
  /** Set when booked from a prospect's page (authenticated path). */
  prospectLeadId?: string | null
  now?: number
}

export type CreateBookingResult =
  | { ok: true; booking: Booking; prospectLeadId: string | null; prospectCreated: boolean }
  | { ok: false; status: 400 | 409; error: string }

/**
 * Book a slot on a page. The slot check runs inside the write: booked
 * times are re-read immediately before insert, and the partial unique
 * index is the final guard. On success the booking is linked to a
 * prospect (the given one, an exact-email match, or a newly created
 * prospect), a timeline event is written, and a preparation task is
 * created for the page owner.
 */
export async function createBooking(
  service: SupabaseClient,
  page: BookingPage,
  input: CreateBookingInput,
): Promise<CreateBookingResult> {
  const name = input.name.trim().slice(0, 120)
  const email = normaliseEmail(input.email)
  if (!name) return { ok: false, status: 400, error: 'A name is required to book the meeting.' }
  if (!EMAIL_PATTERN.test(email)) return { ok: false, status: 400, error: 'That email address does not look valid.' }
  if (!page.meeting_types.includes(input.meetingType)) {
    return { ok: false, status: 400, error: 'That meeting type is not offered on this page.' }
  }
  if (!isValidDate(input.date) || !TIME_PATTERN.test(input.time)) {
    return { ok: false, status: 400, error: 'Choose a valid date and time.' }
  }

  const bookedTimes = await bookedTimesForDate(service, page.id, input.date)
  const open = openBookingSlots(
    page, input.date, bookedTimes, input.now ?? Date.now(),
    await externalBusyRangesForDate(service, page, input.date),
  )
  if (!open.includes(input.time)) {
    return { ok: false, status: 409, error: 'That time is not available. Please choose another slot.' }
  }

  const { data, error } = await service
    .from('meeting_bookings')
    .insert({
      page_id: page.id,
      workspace_id: page.workspace_id,
      prospect_lead_id: input.prospectLeadId ?? null,
      visitor_name: name,
      visitor_email: email,
      meeting_date: input.date,
      meeting_time: input.time,
      meeting_type: input.meetingType,
      status: 'booked',
    })
    .select(BOOKING_COLUMNS)
    .single()
  if (error || !data) {
    if (error?.code === '23505') {
      return { ok: false, status: 409, error: 'That time was just taken. Please choose another slot.' }
    }
    throw error ?? new Error('Booking could not be saved.')
  }
  const booking = data as Booking

  // Link/create the prospect. A failure here must not lose the booking.
  let prospectLeadId = input.prospectLeadId ?? null
  let prospectCreated = false
  if (!prospectLeadId) {
    try {
      const linked = await linkOrCreateProspect(service, {
        ownerId: page.user_id,
        name,
        email,
        phone: input.phone ?? null,
        company: input.company ?? null,
        source: 'booking',
        sourceLabel: `Booking page "${page.title}" booked ${todayInNairobi()}`,
      })
      prospectLeadId = linked.leadId
      prospectCreated = linked.created
      await service.from('meeting_bookings').update({ prospect_lead_id: prospectLeadId }).eq('id', booking.id)
      booking.prospect_lead_id = prospectLeadId
    } catch (reason) {
      console.error('[booking-pages] prospect linking failed', reason)
    }
  }

  const start = slotStart(input.date, input.time)
  const typeLabel = MEETING_TYPES[input.meetingType]
  if (prospectLeadId) {
    await recordActivityEvent(service, {
      leadId: prospectLeadId,
      workspaceId: page.workspace_id,
      eventType: 'meeting_booked',
      summary: `${typeLabel} booked for ${formatDay(input.date)} at ${input.time} EAT via booking page "${page.title}".`,
      actorId: page.user_id,
      details: { booking_id: booking.id, meeting_type: input.meetingType, source: 'booking_page' },
    })
  }

  const prepDue = new Date(Math.max(Date.now(), start.getTime() - 24 * 60 * 60 * 1000))
  const { error: taskError } = await service.from('tasks').insert({
    lead_id: prospectLeadId,
    title: `Prepare for meeting with ${name}`,
    description: `${typeLabel} on ${formatDay(input.date)} at ${input.time} EAT (${page.duration_minutes} minutes), booked via "${page.title}". Visitor: ${name} <${email}>.`,
    due_at: prepDue.toISOString(),
    priority: 'medium',
    status: 'todo',
    task_type: 'follow_up',
    workspace_id: page.workspace_id,
    metadata: { bookingId: booking.id, source: 'booking_page' },
    created_by: page.user_id,
    assigned_to: page.user_id,
  })
  if (taskError) console.error('[booking-pages] preparation task failed', taskError)

  return { ok: true, booking, prospectLeadId, prospectCreated }
}

/** Cancel a live booking; the slot opens again immediately. */
export async function cancelBooking(
  service: SupabaseClient,
  bookingId: string,
): Promise<Booking | null> {
  const { data, error } = await service
    .from('meeting_bookings')
    .update({ status: 'cancelled', updated_at: new Date().toISOString() })
    .eq('id', bookingId)
    .eq('status', 'booked')
    .select(BOOKING_COLUMNS)
    .maybeSingle()
  if (error) throw error
  const booking = (data as Booking | null) ?? null
  if (booking?.prospect_lead_id) {
    await recordActivityEvent(service, {
      leadId: booking.prospect_lead_id,
      workspaceId: booking.workspace_id,
      eventType: 'meeting_cancelled',
      summary: `Meeting on ${formatDay(booking.meeting_date)} at ${String(booking.meeting_time).slice(0, 5)} EAT was cancelled; the slot is open again.`,
      details: { booking_id: booking.id, source: 'booking_page' },
    })
  }
  return booking
}
