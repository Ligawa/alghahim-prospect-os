import { describe, expect, it } from 'vitest'
import {
  cancelBooking,
  candidateSlots,
  createBooking,
  openBookingSlots,
  parseAvailability,
  slugifyBookingTitle,
  validateBookingPageInput,
  type BookingPage,
} from '@/lib/booking-pages'
import { buildIcs, isBookable, slotStart } from '@/lib/meetings'
import { isRateLimited, overHourlyCap } from '@/lib/public-rate-limit'
import { statefulSupabase } from './helpers/stateful-supabase'

// Fixed "now": Friday 11 Dec 2026, 08:00 EAT. Next Monday is 2026-12-14.
const NOW = Date.parse('2026-12-11T08:00:00+03:00')
const MONDAY = '2026-12-14'

const page: BookingPage = {
  id: 'page-1',
  user_id: 'user-1',
  workspace_id: 'ws-1',
  slug: 'wilson-demo',
  title: 'Book a demo with Wilson',
  meeting_types: ['product_demo', 'phone_call', 'onboarding_session', 'support_session'],
  duration_minutes: 30,
  buffer_minutes: 0,
  availability: {
    windows: { mon: [['09:00', '12:00']], tue: [['09:00', '12:00']] },
    blocked_dates: ['2026-12-15'],
  },
  enabled: true,
}

const bookingInput = {
  date: MONDAY,
  time: '09:00',
  meetingType: 'product_demo' as const,
  name: 'Amina Otieno',
  email: 'amina@example.co.ke',
  now: NOW,
}

describe('booking page validation (§3.2)', () => {
  it('accepts the four meeting types and rejects anything else', () => {
    const base = { slug: 'wilson-demo', title: 'Demo', durationMinutes: 30, bufferMinutes: 0 }
    expect(validateBookingPageInput({ ...base, meetingTypes: ['product_demo', 'phone_call', 'onboarding_session', 'support_session'] })).toBeNull()
    expect(validateBookingPageInput({ ...base, meetingTypes: ['lunch'] })).toMatch(/meeting type/)
    expect(validateBookingPageInput({ ...base, meetingTypes: [] })).toMatch(/meeting type/)
  })

  it('rejects bad slugs, durations and empty availability', () => {
    const base = { slug: 'wilson-demo', title: 'Demo', meetingTypes: ['product_demo'], durationMinutes: 30 }
    expect(validateBookingPageInput({ ...base, slug: 'Bad Slug!' })).toMatch(/public link/)
    expect(validateBookingPageInput({ ...base, durationMinutes: 10 })).toMatch(/15 and 120/)
    expect(validateBookingPageInput({ ...base, availability: { windows: {}, blocked_dates: [] } })).toMatch(/availability window/)
  })

  it('slugifies titles and parses availability safely', () => {
    expect(slugifyBookingTitle('Book a Demo with Wilson!')).toBe('book-a-demo-with-wilson')
    expect(parseAvailability(null).windows.mon).toEqual([['09:00', '17:00']])
    expect(parseAvailability({ windows: { mon: [['17:00', '09:00'], ['09:00', '12:00']] }, blocked_dates: ['nope', '2026-12-25'] }))
      .toEqual({ windows: { mon: [['09:00', '12:00']] }, blocked_dates: ['2026-12-25'] })
  })
})

describe('slot logic reuse (§3.2)', () => {
  it('generates candidates from windows, none on blocked or unlisted days', () => {
    expect(candidateSlots(page, MONDAY)).toEqual(['09:00', '09:30', '10:00', '10:30', '11:00', '11:30'])
    expect(candidateSlots(page, '2026-12-15')).toEqual([]) // blocked date
    expect(candidateSlots(page, '2026-12-13')).toEqual([]) // Sunday, no window
  })

  it('respects the 2-hour lead and 30-day window from lib/meetings', () => {
    expect(isBookable(slotStart('2026-12-11', '09:30'), NOW)).toBe(false) // 1.5h lead
    expect(isBookable(slotStart('2026-12-11', '10:00'), NOW)).toBe(true) // exactly 2h
    const fridayPage = { ...page, availability: { windows: { fri: [['09:00', '17:00']] as [string, string][] }, blocked_dates: [] } }
    expect(openBookingSlots(fridayPage, '2026-12-11', [], NOW)).not.toContain('09:30')
    expect(openBookingSlots(fridayPage, '2026-12-11', [], NOW)).toContain('10:00')
    // 30 days after 11 Dec is 10 Jan 2027; a Monday beyond it has no slots.
    expect(openBookingSlots(page, '2027-01-18', [], NOW)).toEqual([])
  })

  it('buffer blocks neighbouring slots on both sides', () => {
    const buffered = { ...page, buffer_minutes: 30 }
    expect(candidateSlots(buffered, MONDAY)).toEqual(['09:00', '10:00', '11:00'])
    // A 10:00 booking occupies 10:00–11:00 with buffer; 09:00 occupies
    // 09:00–10:00, so it stays open, 11:00 stays open.
    expect(openBookingSlots(buffered, MONDAY, ['10:00'], NOW)).toEqual(['09:00', '11:00'])
    // With no buffer, only the booked slot itself closes.
    expect(openBookingSlots(page, MONDAY, ['09:30'], NOW)).toEqual(['09:00', '10:00', '10:30', '11:00', '11:30'])
  })

  it('ICS reuse produces a calendar invite for the slot', () => {
    const ics = buildIcs({ id: 'tok', start: slotStart(MONDAY, '09:00'), summary: 'Product demo', description: 'Demo' })
    expect(ics).toContain('BEGIN:VCALENDAR')
    expect(ics).toContain('DTSTART:20261214T060000Z')
  })

  it('rate limit is max 4 per hour', () => {
    const key = `test-${Date.now()}`
    for (let i = 0; i < 4; i += 1) expect(isRateLimited(key, NOW)).toBe(false)
    expect(isRateLimited(key, NOW)).toBe(true)
    expect(isRateLimited(key, NOW + 61 * 60 * 1000)).toBe(false)
    expect(overHourlyCap(4)).toBe(true)
    expect(overHourlyCap(3)).toBe(false)
  })
})

describe('booking write (§3.2 acceptance)', () => {
  it('books, links a new prospect, writes timeline + preparation task', async () => {
    const db = statefulSupabase()
    const result = await createBooking(db.client, page, bookingInput)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.prospectCreated).toBe(true)
    expect(result.booking.prospect_lead_id).toBe(result.prospectLeadId)

    const saved = db.rows('saved_leads')
    expect(saved).toHaveLength(1)
    expect(saved[0].emails).toEqual(['amina@example.co.ke'])
    expect(String(saved[0].notes)).toMatch(/Source: Booking page "Book a demo with Wilson" booked \d{4}-\d{2}-\d{2}/)

    // contact_enrichment.lead_id is saved_leads.id, never leads.id.
    const contacts = db.rows('contact_enrichment')
    expect(contacts).toHaveLength(1)
    expect(contacts[0].lead_id).toBe(saved[0].id)
    expect(contacts[0].lead_id).not.toBe(saved[0].lead_id)

    const timeline = db.rows('activity_events')
    expect(timeline).toHaveLength(1)
    expect(timeline[0].event_type).toBe('meeting_booked')
    expect(timeline[0].lead_id).toBe(result.prospectLeadId)

    const tasks = db.rows('tasks')
    expect(tasks).toHaveLength(1)
    expect(tasks[0].title).toBe('Prepare for meeting with Amina Otieno')
    expect(tasks[0].assigned_to).toBe('user-1')
    expect(tasks[0].lead_id).toBe(result.prospectLeadId)
  })

  it('refuses a double-booking of the same slot', async () => {
    const db = statefulSupabase()
    const first = await createBooking(db.client, page, bookingInput)
    expect(first.ok).toBe(true)
    const second = await createBooking(db.client, page, { ...bookingInput, name: 'Brian', email: 'brian@example.co.ke' })
    expect(second).toEqual({ ok: false, status: 409, error: 'That time is not available. Please choose another slot.' })
    expect(db.rows('meeting_bookings')).toHaveLength(1)
    // The refused visitor was not turned into a prospect.
    expect(db.rows('saved_leads')).toHaveLength(1)
  })

  it('cancelling frees the slot for a new booking', async () => {
    const db = statefulSupabase()
    const first = await createBooking(db.client, page, bookingInput)
    if (!first.ok) throw new Error('setup booking failed')
    expect(openBookingSlots(page, MONDAY, ['09:00'], NOW)).not.toContain('09:00')

    const cancelled = await cancelBooking(db.client, first.booking.id)
    expect(cancelled?.status).toBe('cancelled')
    expect(db.rows('activity_events').some((row) => row.event_type === 'meeting_cancelled')).toBe(true)

    const rebooked = await createBooking(db.client, page, { ...bookingInput, name: 'Brian', email: 'brian@example.co.ke' })
    expect(rebooked.ok).toBe(true)
    expect(db.rows('meeting_bookings').filter((row) => row.status === 'booked')).toHaveLength(1)
  })

  it('public booking matching a saved prospect email links instead of duplicating', async () => {
    const db = statefulSupabase({
      saved_leads: [{
        id: 'saved-1', lead_id: 'lead-1', user_id: 'user-1', place_id: 'east-africa:abc',
        company: 'Amina Ltd', emails: ['amina@example.co.ke'], status: 'contacted',
      }],
    })
    const result = await createBooking(db.client, page, bookingInput)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.prospectCreated).toBe(false)
    expect(result.prospectLeadId).toBe('lead-1')
    expect(db.rows('saved_leads')).toHaveLength(1)
    expect(db.rows('leads')).toHaveLength(0)
  })

  it('booking from a prospect page links that prospect directly', async () => {
    const db = statefulSupabase()
    const result = await createBooking(db.client, page, { ...bookingInput, prospectLeadId: 'lead-9' })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.prospectLeadId).toBe('lead-9')
    expect(db.rows('saved_leads')).toHaveLength(0) // no new prospect created
    expect(db.rows('activity_events')[0].lead_id).toBe('lead-9')
    expect(db.rows('tasks')[0].lead_id).toBe('lead-9')
  })

  it('repeat bookings from the same email never duplicate the prospect', async () => {
    const db = statefulSupabase()
    await createBooking(db.client, page, bookingInput)
    const second = await createBooking(db.client, page, { ...bookingInput, time: '10:00' })
    expect(second.ok).toBe(true)
    expect(db.rows('saved_leads')).toHaveLength(1)
    expect(db.rows('leads')).toHaveLength(1)
  })

  it('rejects unoffered types and invalid visitors', async () => {
    const db = statefulSupabase()
    const demoOnly = { ...page, meeting_types: ['product_demo'] }
    expect(await createBooking(db.client, demoOnly, { ...bookingInput, meetingType: 'phone_call' }))
      .toMatchObject({ ok: false, status: 400 })
    expect(await createBooking(db.client, page, { ...bookingInput, email: 'not-an-email' }))
      .toMatchObject({ ok: false, status: 400 })
    expect(db.rows('meeting_bookings')).toHaveLength(0)
  })
})
