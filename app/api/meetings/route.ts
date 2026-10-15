import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { isResendConfigured, sendResendEmail } from '@/lib/resend'
import { createServiceClient } from '@/lib/supabase/server'
import {
  MEETING_MINUTES,
  MEETING_TYPES,
  SLOT_TIMES,
  buildIcs,
  formatDay,
  formatMeetingTime,
  isBookable,
  isMeetingType,
  isValidDate,
  nextAvailability,
  openSlots,
  slotStart,
  todayInNairobi,
} from '@/lib/meetings'

export const dynamic = 'force-dynamic'

const SALES_INBOX = 'info@alghahim.co.ke'
const SALES_SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'
const MAX_BOOKINGS_PER_HOUR = 4
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

function field(body: Record<string, unknown>, key: string, max: number) {
  const value = body[key]
  return typeof value === 'string' ? value.trim().slice(0, max) : ''
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!)
}

export async function GET(request: Request) {
  const service = createServiceClient()
  const date = new URL(request.url).searchParams.get('date')?.trim() ?? ''
  const today = todayInNairobi()

  if (date) {
    if (!isValidDate(date)) return NextResponse.json({ error: 'Use the date format YYYY-MM-DD.' }, { status: 400 })
    const slots = await openSlots(service, date)
    const next = slots.length ? [] : await nextAvailability(service, date > today ? date : today, 3)
    return NextResponse.json({ date, label: formatDay(date), slots, next })
  }
  return NextResponse.json({ today, next: await nextAvailability(service, today, 3) })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const date = field(body, 'date', 10)
  const time = field(body, 'time', 5)
  const meetingType = body.meetingType
  const name = field(body, 'name', 120)
  const email = field(body, 'email', 200).toLowerCase()
  const phone = field(body, 'phone', 40) || null
  const company = field(body, 'company', 160) || null
  const notes = field(body, 'notes', 1000) || null
  const timezone = field(body, 'timezone', 60) || null

  if (!isMeetingType(meetingType)) return NextResponse.json({ error: 'Choose a product demo, phone call, onboarding session or support session.' }, { status: 400 })
  if (!name) return NextResponse.json({ error: 'A name is required to book the meeting.' }, { status: 400 })
  if (!EMAIL_PATTERN.test(email)) return NextResponse.json({ error: 'That email address does not look valid. Ask the caller to repeat it.' }, { status: 400 })
  if (meetingType === 'phone_call' && !phone) return NextResponse.json({ error: 'A phone number is required for a phone call.' }, { status: 400 })
  if (!isValidDate(date) || !SLOT_TIMES.includes(time)) {
    return NextResponse.json({ error: `Meetings start on the hour or half hour between ${SLOT_TIMES[0]} and ${SLOT_TIMES[SLOT_TIMES.length - 1]}, Monday to Friday, East Africa Time.` }, { status: 400 })
  }

  const start = slotStart(date, time)
  const service = createServiceClient()
  const slots = await openSlots(service, date)
  if (!isBookable(start) || !slots.includes(time)) {
    return NextResponse.json({ error: 'That time is not available.', date, label: formatDay(date), slots, next: slots.length ? [] : await nextAvailability(service, date, 3) }, { status: 409 })
  }

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  const ipHash = createHash('sha256').update(ip).digest('hex')
  const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
  const { count } = await service.from('meeting_requests').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', since)
  if ((count ?? 0) >= MAX_BOOKINGS_PER_HOUR) {
    return NextResponse.json({ error: 'Too many bookings from this connection. Ask the caller to email info@alghahim.co.ke.' }, { status: 429 })
  }

  const { data: saved, error } = await service
    .from('meeting_requests')
    .insert({ starts_at: start.toISOString(), duration_minutes: MEETING_MINUTES, meeting_type: meetingType, name, email, phone, company, notes, caller_timezone: timezone, ip_hash: ipHash })
    .select('id')
    .single()

  if (error || !saved) {
    if (error?.code === '23505') {
      const fresh = await openSlots(service, date)
      return NextResponse.json({ error: 'That time was just taken.', date, label: formatDay(date), slots: fresh, next: fresh.length ? [] : await nextAvailability(service, date, 3) }, { status: 409 })
    }
    console.error('[meetings] failed to save booking', error)
    return NextResponse.json({ error: 'The booking could not be saved. Offer the contact form instead.' }, { status: 500 })
  }

  const typeLabel = MEETING_TYPES[meetingType]
  const when = formatMeetingTime(start)
  let emailSent = false

  if (isResendConfigured()) {
    const ics = buildIcs({ id: saved.id, start, summary: `${typeLabel} with Alghahim`, description: `${typeLabel} with the Alghahim team. Reply to info@alghahim.co.ke to reschedule.` })
    const attachments = [{ filename: 'alghahim-meeting.ics', content: Buffer.from(ics).toString('base64') }]
    const connect = meetingType === 'phone_call' ? `We will call you on ${phone}.` : 'We will email you the video call link before the meeting.'

    const toCaller = await sendResendEmail(
      {
        from: SALES_SENDER,
        to: [email],
        replyTo: SALES_INBOX,
        subject: `Your ${typeLabel.toLowerCase()} with Alghahim is confirmed`,
        text: `Hello ${name},\n\nYour ${typeLabel.toLowerCase()} with the Alghahim team is confirmed for ${when} (${MEETING_MINUTES} minutes).\n\n${connect}\n\nNeed to change the time? Reply to this email or write to ${SALES_INBOX}.\n\nAlghahim Africa`,
        html: `<p>Hello ${escapeHtml(name)},</p><p>Your <strong>${escapeHtml(typeLabel.toLowerCase())}</strong> with the Alghahim team is confirmed for <strong>${escapeHtml(when)}</strong> (${MEETING_MINUTES} minutes).</p><p>${escapeHtml(connect)}</p><p>Need to change the time? Reply to this email or write to ${SALES_INBOX}.</p><p>Alghahim Africa</p>`,
        attachments,
      },
      `meeting/${saved.id}/caller`,
    )
    emailSent = toCaller.ok
    if (!toCaller.ok) console.error('[meetings] failed to email caller', toCaller.error)

    const rows: [string, string | null][] = [
      ['When', when],
      ['Type', typeLabel],
      ['Name', name],
      ['Email', email],
      ['Phone', phone],
      ['Company', company],
      ['Caller timezone', timezone],
      ['Notes', notes],
    ]
    const toTeam = await sendResendEmail(
      {
        from: SALES_SENDER,
        to: [SALES_INBOX],
        replyTo: `${name.replace(/[<>"]/g, '')} <${email}>`,
        subject: `Meeting booked: ${typeLabel} on ${when}`,
        text: rows.map(([label, value]) => `${label}: ${value ?? '-'}`).join('\n'),
        html: `<h2>New meeting booked through Wilson</h2><table cellpadding="6">${rows.map(([label, value]) => `<tr><td><strong>${label}</strong></td><td>${escapeHtml(value ?? '-')}</td></tr>`).join('')}</table>`,
        attachments,
      },
      `meeting/${saved.id}/team`,
    )
    if (!toTeam.ok) console.error('[meetings] failed to email team', toTeam.error)
    await service.from('meeting_requests').update({ email_status: emailSent && toTeam.ok ? 'sent' : 'failed' }).eq('id', saved.id)
  } else {
    await service.from('meeting_requests').update({ email_status: 'not_configured' }).eq('id', saved.id)
  }

  return NextResponse.json({ ok: true, id: saved.id, typeLabel, when, emailSent })
}
