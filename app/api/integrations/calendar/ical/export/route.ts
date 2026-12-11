import { NextResponse } from 'next/server'
import { buildIcsFeed, signIcalExportToken, verifyIcalExportToken } from '@/lib/calendar-sync'
import { authorizeWorkspaceMember } from '@/lib/integration-server'
import { createServiceClient } from '@/lib/supabase/server'
import { originOf } from '@/lib/marketing'

/** Issue the user's private iCal subscribe URL for their Prospect OS bookings. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const token = signIcalExportToken({ w: workspaceId!, u: auth.user.id })
  return NextResponse.json({ url: `${originOf(request)}/api/integrations/calendar/ical/export?token=${token}` })
}

export async function GET(request: Request) {
  const payload = verifyIcalExportToken(new URL(request.url).searchParams.get('token'))
  if (!payload) return new Response('Invalid or expired calendar link.', { status: 401 })
  const service = createServiceClient()
  const { data: page } = await service.from('meeting_booking_pages').select('id, duration_minutes')
    .eq('workspace_id', payload.w).eq('user_id', payload.u).maybeSingle()
  const events: { id: string; title: string; start: string; end: string; description?: string }[] = []
  if (page) {
    const { data: bookings } = await service.from('meeting_bookings')
      .select('id, visitor_name, visitor_email, meeting_date, meeting_time, meeting_type, status')
      .eq('page_id', page.id).neq('status', 'cancelled')
      .order('meeting_date', { ascending: true }).limit(500)
    for (const b of bookings ?? []) {
      const start = new Date(`${b.meeting_date}T${String(b.meeting_time).slice(0, 5)}:00+03:00`)
      if (Number.isNaN(start.getTime())) continue
      const end = new Date(start.getTime() + (page.duration_minutes ?? 30) * 60_000)
      events.push({ id: b.id, title: `${b.meeting_type || 'Meeting'} with ${b.visitor_name || 'guest'}`,
        start: start.toISOString(), end: end.toISOString(), description: b.visitor_email ? `Guest: ${b.visitor_email}` : undefined })
    }
  }
  return new Response(buildIcsFeed(events), {
    headers: { 'Content-Type': 'text/calendar; charset=utf-8', 'Content-Disposition': 'inline; filename="prospect-os-bookings.ics"', 'Cache-Control': 'private, max-age=300' },
  })
}
