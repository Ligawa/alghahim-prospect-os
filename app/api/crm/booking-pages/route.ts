import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { crmWorkspaceError } from '@/lib/crm-access'
import { isMeetingType } from '@/lib/meetings'
import {
  BOOKING_COLUMNS,
  BOOKING_PAGE_COLUMNS,
  cancelBooking,
  createBooking,
  parseAvailability,
  validateBookingPageInput,
  type BookingPage,
} from '@/lib/booking-pages'
import { sendBookingConfirmation } from '@/lib/booking-email'

/**
 * Admin side of §3.2: the signed-in user's own booking page (one per
 * user), its bookings, cancellation, and booking on behalf of a saved
 * prospect from the prospect's page. The public page lives at
 * /book/<slug> with its API at /api/book/<slug>.
 */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function setupError(error: { code?: string }) {
  const missing = error.code === '42P01' || error.code === 'PGRST205'
  return NextResponse.json({
    error: missing
      ? 'Booking pages are not set up yet. Apply the Phase 3 migration (202612110002), then reload.'
      : 'Booking pages could not be saved. Please try again.',
  }, { status: missing ? 503 : 500 })
}

async function authorize(workspaceId: string) {
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return { response: auth.response } as const
  const moduleError = await crmWorkspaceError(auth.service, workspaceId)
  if (moduleError) return { response: moduleError } as const
  return { auth } as const
}

function shapePage(row: Record<string, unknown>): BookingPage {
  return {
    ...(row as unknown as BookingPage),
    availability: parseAvailability(row.availability),
    meeting_types: Array.isArray(row.meeting_types) ? row.meeting_types.map(String) : [],
  }
}

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')?.trim() ?? ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service, user } = authorized.auth

  const { data: pageRow, error } = await service
    .from('meeting_booking_pages')
    .select(BOOKING_PAGE_COLUMNS)
    .eq('user_id', user.id)
    .maybeSingle()
  if (error) return setupError(error)
  if (!pageRow) return NextResponse.json({ page: null, bookings: [] })

  const { data: bookings, error: bookingsError } = await service
    .from('meeting_bookings')
    .select(BOOKING_COLUMNS)
    .eq('page_id', pageRow.id)
    .order('meeting_date', { ascending: false })
    .order('meeting_time', { ascending: false })
    .limit(100)
  if (bookingsError) return setupError(bookingsError)
  return NextResponse.json({ page: shapePage(pageRow as Record<string, unknown>), bookings: bookings ?? [] })
}

/** Create or edit the user's own page (one page per user). */
export async function PUT(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Booking page details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!workspaceId) return NextResponse.json({ error: 'Workspace id is required.' }, { status: 400 })
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service, user } = authorized.auth

  const validationError = validateBookingPageInput(body)
  if (validationError) return NextResponse.json({ error: validationError }, { status: 400 })

  const { data: slugOwner, error: slugError } = await service
    .from('meeting_booking_pages')
    .select('user_id')
    .eq('slug', String(body.slug))
    .maybeSingle()
  if (slugError) return setupError(slugError)
  if (slugOwner && slugOwner.user_id !== user.id) {
    return NextResponse.json({ error: 'That public link is already taken. Choose another.' }, { status: 409 })
  }

  const { data, error } = await service
    .from('meeting_booking_pages')
    .upsert(
      {
        user_id: user.id,
        workspace_id: workspaceId,
        slug: String(body.slug),
        title: String(body.title).trim(),
        meeting_types: body.meetingTypes as string[],
        duration_minutes: Number(body.durationMinutes),
        buffer_minutes: Number(body.bufferMinutes ?? 0),
        availability: parseAvailability(body.availability),
        enabled: body.enabled !== false,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'user_id' },
    )
    .select(BOOKING_PAGE_COLUMNS)
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ page: shapePage(data as Record<string, unknown>) })
}

/** Update a booking's status; cancelling frees the slot. */
export async function PATCH(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Booking details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const bookingId = typeof body.bookingId === 'string' ? body.bookingId.trim() : ''
  const status = typeof body.status === 'string' ? body.status : ''
  if (!workspaceId || !bookingId) return NextResponse.json({ error: 'Workspace and booking ids are required.' }, { status: 400 })
  if (!['cancelled', 'completed', 'no_show'].includes(status)) {
    return NextResponse.json({ error: 'Choose cancelled, completed or no-show.' }, { status: 400 })
  }
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service, user } = authorized.auth

  const { data: pageRow, error: pageError } = await service
    .from('meeting_booking_pages')
    .select('id')
    .eq('user_id', user.id)
    .maybeSingle()
  if (pageError) return setupError(pageError)
  if (!pageRow) return NextResponse.json({ error: 'You do not have a booking page yet.' }, { status: 404 })

  const { data: bookingRow, error: bookingError } = await service
    .from('meeting_bookings')
    .select(BOOKING_COLUMNS)
    .eq('id', bookingId)
    .eq('page_id', pageRow.id)
    .maybeSingle()
  if (bookingError) return setupError(bookingError)
  if (!bookingRow) return NextResponse.json({ error: 'Booking not found on your page.' }, { status: 404 })

  if (status === 'cancelled') {
    const cancelled = await cancelBooking(service, bookingId)
    return NextResponse.json({ booking: cancelled ?? { ...bookingRow, status: 'cancelled' } })
  }
  const { data, error } = await service
    .from('meeting_bookings')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', bookingId)
    .select(BOOKING_COLUMNS)
    .single()
  if (error) return setupError(error)
  return NextResponse.json({ booking: data })
}

/**
 * Book from a prospect's page: the booking links to that prospect,
 * lands on its timeline, and creates the preparation task. The visitor
 * details default to the prospect's saved contact email.
 */
export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  if (!isRecord(body)) return NextResponse.json({ error: 'Booking details are required.' }, { status: 400 })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  const prospectLeadId = typeof body.prospectLeadId === 'string' ? body.prospectLeadId.trim() : ''
  if (!workspaceId || !prospectLeadId) {
    return NextResponse.json({ error: 'Workspace and prospect ids are required.' }, { status: 400 })
  }
  if (!isMeetingType(body.meetingType)) {
    return NextResponse.json({ error: 'Choose a product demo, phone call, onboarding session or support session.' }, { status: 400 })
  }
  const authorized = await authorize(workspaceId)
  if ('response' in authorized) return authorized.response
  const { service, user } = authorized.auth

  const { data: saved, error: savedError } = await service
    .from('saved_leads')
    .select('lead_id, company, emails, phone')
    .eq('user_id', user.id)
    .eq('lead_id', prospectLeadId)
    .maybeSingle()
  if (savedError) return setupError(savedError)
  if (!saved) return NextResponse.json({ error: 'Save this prospect before booking a meeting for them.' }, { status: 403 })

  const { data: pageRow, error: pageError } = await service
    .from('meeting_booking_pages')
    .select(BOOKING_PAGE_COLUMNS)
    .eq('user_id', user.id)
    .maybeSingle()
  if (pageError) return setupError(pageError)
  if (!pageRow) {
    return NextResponse.json({ error: 'Create your booking page first (Meetings in the CRM sidebar), then book from the prospect page.' }, { status: 409 })
  }
  const page = shapePage(pageRow as Record<string, unknown>)

  const emails = Array.isArray(saved.emails) ? saved.emails.filter((email): email is string => typeof email === 'string') : []
  const result = await createBooking(service, page, {
    date: typeof body.date === 'string' ? body.date : '',
    time: typeof body.time === 'string' ? body.time : '',
    meetingType: body.meetingType,
    name: typeof body.name === 'string' && body.name.trim() ? body.name : String(saved.company ?? ''),
    email: typeof body.email === 'string' && body.email.trim() ? body.email : emails[0] ?? '',
    phone: typeof saved.phone === 'string' ? saved.phone : null,
    company: typeof saved.company === 'string' ? saved.company : null,
    prospectLeadId,
  })
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: result.status })

  const emailSent = await sendBookingConfirmation(page, result.booking)
  return NextResponse.json({ booking: result.booking, emailSent }, { status: 201 })
}
