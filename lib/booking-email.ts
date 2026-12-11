/**
 * Booking confirmation email (§3.2): the existing Resend path and ICS
 * builder from lib/meetings.ts, addressed for a per-user booking page.
 * Sends to the visitor (with the ICS attached) and, when the owner's
 * email is known, a notification to the owner. Returns whether the
 * visitor email went out; never throws into the booking write.
 */

import { MEETING_TYPES, buildIcs, formatMeetingTime, slotStart, type MeetingType } from '@/lib/meetings'
import { isResendConfigured, sendResendEmail } from '@/lib/resend'
import type { Booking, BookingPage } from '@/lib/booking-pages'

const SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'
const INBOX = 'info@alghahim.co.ke'

function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)
}

export async function sendBookingConfirmation(
  page: Pick<BookingPage, 'title' | 'duration_minutes'>,
  booking: Booking,
  ownerEmail?: string | null,
): Promise<boolean> {
  if (!isResendConfigured()) return false
  const typeLabel = MEETING_TYPES[booking.meeting_type as MeetingType] ?? 'Meeting'
  const start = slotStart(booking.meeting_date, String(booking.meeting_time).slice(0, 5))
  const when = formatMeetingTime(start)
  const ics = buildIcs({
    id: booking.ics_token,
    start,
    summary: `${typeLabel} — ${page.title}`,
    description: `${typeLabel} booked via "${page.title}". Reply to this email to reschedule.`,
  })
  const attachments = [{ filename: 'meeting.ics', content: Buffer.from(ics).toString('base64') }]

  const toVisitor = await sendResendEmail(
    {
      from: SENDER,
      to: [booking.visitor_email],
      replyTo: ownerEmail ?? INBOX,
      subject: `Your ${typeLabel.toLowerCase()} is confirmed — ${when}`,
      text: `Hello ${booking.visitor_name},\n\nYour ${typeLabel.toLowerCase()} (${page.title}) is confirmed for ${when} (${page.duration_minutes} minutes).\n\nA calendar invite is attached. Need to change the time? Reply to this email.\n\nAlghahim Africa`,
      html: `<p>Hello ${escapeHtml(booking.visitor_name)},</p><p>Your <strong>${escapeHtml(typeLabel.toLowerCase())}</strong> (${escapeHtml(page.title)}) is confirmed for <strong>${escapeHtml(when)}</strong> (${page.duration_minutes} minutes).</p><p>A calendar invite is attached. Need to change the time? Reply to this email.</p><p>Alghahim Africa</p>`,
      attachments,
    },
    `booking/${booking.id}/visitor`,
  )
  if (!toVisitor.ok) console.error('[booking-email] visitor confirmation failed', toVisitor.error)

  if (ownerEmail && ownerEmail.toLowerCase() !== booking.visitor_email.toLowerCase()) {
    const toOwner = await sendResendEmail(
      {
        from: SENDER,
        to: [ownerEmail],
        replyTo: `${booking.visitor_name.replace(/[<>\"]/g, '')} <${booking.visitor_email}>`,
        subject: `Meeting booked: ${typeLabel} with ${booking.visitor_name} on ${when}`,
        text: `When: ${when}\nType: ${typeLabel}\nName: ${booking.visitor_name}\nEmail: ${booking.visitor_email}\nPage: ${page.title}`,
        html: `<h2>New meeting booked</h2><p><strong>${escapeHtml(typeLabel)}</strong> with ${escapeHtml(booking.visitor_name)} (${escapeHtml(booking.visitor_email)}) on <strong>${escapeHtml(when)}</strong>, via "${escapeHtml(page.title)}". A preparation task is in your queue.</p>`,
        attachments,
      },
      `booking/${booking.id}/owner`,
    )
    if (!toOwner.ok) console.error('[booking-email] owner notification failed', toOwner.error)
  }
  return toVisitor.ok
}
