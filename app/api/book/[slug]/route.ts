import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { MEETING_TYPES, formatDay, isMeetingType, isValidDate, todayInNairobi } from '@/lib/meetings'
import {
  BOOKING_COLUMNS,
  BOOKING_PAGE_COLUMNS,
  bookedTimesForDate,
  externalBusyRangesForDate,
  cancelBooking,
  createBooking,
  nextBookingAvailability,
  openBookingSlots,
  parseAvailability,
  type BookingPage,
} from '@/lib/booking-pages'
import { sendBookingConfirmation } from '@/lib/booking-email'
import { sendSlackAlert } from '@/lib/slack-server'
import { ipHashFromRequest, isRateLimited, oneHourAgoIso, overHourlyCap } from '@/lib/public-rate-limit'
import { claimPublicUsage, hashBucket } from '@/lib/provider-quotas'

export const dynamic = 'force-dynamic'

/**
 * Public booking page API (§3.2): no sign-in, rate-limited the same way
 * as the existing meetings route (max 4 bookings per hour per IP and
 * per visitor email). Writes go through the service client after the
 * rate-limit and slot checks; no anon policies are granted.
 */

async function loadPage(slug: string): Promise<BookingPage | null> {
  const service = createServiceClient()
  const { data, error } = await service
    .from('meeting_booking_pages')
    .select(BOOKING_PAGE_COLUMNS)
    .eq('slug', slug)
    .eq('enabled', true)
    .maybeSingle()
  if (error) {
    console.error('[book] page lookup failed (migration 202612110002 applied?)', error)
    return null
  }
  if (!data) return null
  return {
    ...(data as unknown as BookingPage),
    availability: parseAvailability((data as Record<string, unknown>).availability),
  }
}

function pageNotFound() {
  return NextResponse.json({ error: 'This booking page is not available.' }, { status: 404 })
}

export async function GET(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = await loadPage(slug)
  if (!page) return pageNotFound()
  const service = createServiceClient()
  const date = new URL(request.url).searchParams.get('date')?.trim() ?? ''
  const today = todayInNairobi()
  const types = page.meeting_types
    .filter(isMeetingType)
    .map((type) => ({ value: type, label: MEETING_TYPES[type] }))

  if (date) {
    if (!isValidDate(date)) return NextResponse.json({ error: 'Use the date format YYYY-MM-DD.' }, { status: 400 })
    const slots = openBookingSlots(page, date, await bookedTimesForDate(service, page.id, date), Date.now(), await externalBusyRangesForDate(service, page, date))
    const next = slots.length ? [] : await nextBookingAvailability(service, page, date > today ? date : today, 5)
    return NextResponse.json({
      title: page.title, durationMinutes: page.duration_minutes, types, date, label: formatDay(date), slots, next,
    })
  }
  return NextResponse.json({
    title: page.title,
    durationMinutes: page.duration_minutes,
    types,
    today,
    next: await nextBookingAvailability(service, page, today, 5),
  })
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = await loadPage(slug)
  if (!page) return pageNotFound()
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })
  if (!isMeetingType(body.meetingType)) {
    return NextResponse.json({ error: 'Choose a product demo, phone call, onboarding session or support session.' }, { status: 400 })
  }

  if (isRateLimited(`book:${ipHashFromRequest(request)}`)) {
    return NextResponse.json({ error: 'Too many bookings from this connection. Please try again in an hour.' }, { status: 429 })
  }
  const service = createServiceClient()
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
  if (email) {
    const { count } = await service
      .from('meeting_bookings')
      .select('id', { count: 'exact', head: true })
      .eq('visitor_email', email)
      .gte('created_at', oneHourAgoIso())
    if (overHourlyCap(count ?? 0)) {
      return NextResponse.json({ error: 'Too many bookings for this email address. Please try again in an hour.' }, { status: 429 })
    }
  }

  const [byIp, byEmail] = await Promise.all([
    claimPublicUsage(service, hashBucket(`book-ip:${slug}:${ipHashFromRequest(request)}`), 'bookings', 20),
    email ? claimPublicUsage(service, hashBucket(`book-email:${slug}:${email}`), 'bookings', 10) : Promise.resolve(true),
  ])
  if (!byIp || !byEmail) return NextResponse.json({ error: 'Too many bookings today. Please try again tomorrow.' }, { status: 429 })
  const result = await createBooking(service, page, {
    date: typeof body.date === 'string' ? body.date : '',
    time: typeof body.time === 'string' ? body.time : '',
    meetingType: body.meetingType,
    name: typeof body.name === 'string' ? body.name : '',
    email,
    phone: typeof body.phone === 'string' ? body.phone.slice(0, 40) : null,
    company: typeof body.company === 'string' ? body.company.slice(0, 160) : null,
  })
  if (!result.ok) {
    const date = typeof body.date === 'string' ? body.date : ''
    const slots = isValidDate(date)
      ? openBookingSlots(page, date, await bookedTimesForDate(service, page.id, date), Date.now(), await externalBusyRangesForDate(service, page, date))
      : []
    return NextResponse.json({ error: result.error, slots }, { status: result.status })
  }

  let ownerEmail: string | null = null
  try {
    const { data } = await service.auth.admin.getUserById(page.user_id)
    ownerEmail = data?.user?.email ?? null
  } catch {
    ownerEmail = null
  }
  const emailSent = await sendBookingConfirmation(page, result.booking, ownerEmail)
  await sendSlackAlert(service, page.workspace_id, 'booking', `${result.booking.visitor_name ?? 'A visitor'} booked ${result.booking.meeting_type ?? 'a meeting'} on ${result.booking.meeting_date ?? ''} at ${String(result.booking.meeting_time ?? '').slice(0,5)}.`)
  return NextResponse.json({
    ok: true,
    bookingId: result.booking.id,
    cancelToken: result.booking.ics_token,
    typeLabel: MEETING_TYPES[body.meetingType],
    date: result.booking.meeting_date,
    time: String(result.booking.meeting_time).slice(0, 5),
    emailSent,
  }, { status: 201 })
}

/** Visitor cancellation with the token from their confirmation. */
export async function DELETE(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const page = await loadPage(slug)
  if (!page) return pageNotFound()
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  const token = typeof body?.token === 'string' ? body.token.trim() : ''
  if (!token) return NextResponse.json({ error: 'A cancellation token is required.' }, { status: 400 })
  const service = createServiceClient()
  const { data: booking, error } = await service
    .from('meeting_bookings')
    .select(BOOKING_COLUMNS)
    .eq('page_id', page.id)
    .eq('ics_token', token)
    .maybeSingle()
  if (error || !booking) return NextResponse.json({ error: 'Booking not found.' }, { status: 404 })
  const cancelled = await cancelBooking(service, booking.id)
  return NextResponse.json({ ok: true, cancelled: Boolean(cancelled) })
}
