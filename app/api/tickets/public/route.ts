import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { isHoneypotFilled, validatePublicTicket, type PublicTicketInput } from '@/lib/tickets'
import { buildTicketEmail, insertTicketWithNumber } from '@/lib/ticket-number'
import { sendSlackAlert } from '@/lib/slack-server'
import { sendChatEmail } from '@/lib/chat-email'

export const dynamic = 'force-dynamic'

/**
 * Public ticket creation (share link + website embed). No sign-in;
 * name/email/subject/category/message + mandatory consent. CORS open
 * because the embed runs on the customer's site; the workspace id is
 * a scope identifier, not a secret. Spam: honeypot + rate limit.
 * Needs migration 202612110007 (requester columns); answers 503
 * until Wilson approves applying it.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

const hits = new Map<string, number[]>()
function rateLimited(key: string, max = 5, windowMs = 60 * 60_000): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  recent.push(now)
  hits.set(key, recent)
  return recent.length > max
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

async function workspaceName(workspaceId: string): Promise<string | null | undefined> {
  const service = createServiceClient()
  const { data } = await service
    .from('workspaces')
    .select('id, name, company_name')
    .eq('id', workspaceId)
    .maybeSingle()
  if (!data) return undefined
  return (data.company_name as string) ?? (data.name as string) ?? null
}

/** Share-page / embed config: workspace display name only. */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId') ?? ''
  if (!UUID.test(workspaceId)) return NextResponse.json({ error: 'Invalid workspace.' }, { status: 400, headers: CORS })
  const name = await workspaceName(workspaceId)
  if (name === undefined) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404, headers: CORS })
  return NextResponse.json({ workspaceName: name }, { headers: CORS })
}

export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | (PublicTicketInput & { workspaceId?: unknown; source?: unknown })
    | null
  if (!body) return NextResponse.json({ error: 'Ticket details are required.' }, { status: 400, headers: CORS })
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId.trim() : ''
  if (!UUID.test(workspaceId)) return NextResponse.json({ error: 'Invalid workspace.' }, { status: 400, headers: CORS })

  // Bot: pretend it worked, create nothing.
  if (isHoneypotFilled(body)) return NextResponse.json({ ok: true }, { status: 201, headers: CORS })

  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  if (rateLimited(`${workspaceId}:${ip}`)) {
    return NextResponse.json(
      { error: 'Too many tickets from this connection. Please try again in an hour.' },
      { status: 429, headers: CORS },
    )
  }

  const valid = validatePublicTicket(body)
  if (!valid.ok) return NextResponse.json({ error: valid.error }, { status: 400, headers: CORS })
  const { ticket } = valid

  const service = createServiceClient()
  const name = await workspaceName(workspaceId)
  if (name === undefined) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404, headers: CORS })

  const { data: members } = await service
    .from('workspace_members')
    .select('user_id, role')
    .eq('workspace_id', workspaceId)
  const ownerId = (members ?? []).find((m) => m.role === 'workspace_admin')?.user_id
    ?? (members ?? [])[0]?.user_id
    ?? null

  const { ticket: created, ticketNumber, error } = await insertTicketWithNumber(service, {
      workspace_id: workspaceId,
      company_id: null,
      title: ticket.subject,
      description: ticket.message,
      status: 'open',
      priority: 'normal',
      owner_id: ownerId,
      created_by: ownerId,
      requester_name: ticket.name,
      requester_email: ticket.email,
      category: ticket.category,
      source: body.source === 'embed' ? 'embed' : 'share_link',
      consent_at: new Date().toISOString(),
    })

  if (error || !created) {
    const missingSchema = error?.code === '42P01' || error?.code === '42703'
      || error?.code === 'PGRST204' || error?.code === 'PGRST205' || error?.code === '23502'
    console.error('[public-tickets] insert failed', error)
    return NextResponse.json(
      {
        error: missingSchema
          ? 'Online ticketing is not switched on for this workspace yet. Please contact us by email instead.'
          : 'Your ticket could not be created. Please try again.',
      },
      { status: missingSchema ? 503 : 500, headers: CORS },
    )
  }

  // Email the customer their ticket number (Wilson, 11 Dec 2026).
  const email = buildTicketEmail({
    ticketNumber, workspaceName: name, requesterName: ticket.name,
    title: ticket.subject, source: 'public',
  })
  await sendSlackAlert(service, workspaceId, 'ticket', `${ticketNumber}: ${ticket.subject} (from ${ticket.name})`)
  const sent = await sendChatEmail(ticket.email, email, `ticket-number-${ticketNumber}`)
  if (!sent.ok) console.error('[public-tickets] ticket email failed', sent.error)

  return NextResponse.json(
    { ok: true, ticketId: created.id, ticketNumber, emailSent: sent.ok, message: `Thank you, ${ticket.name}. Your ticket ${ticketNumber} has been received${name ? ` by ${name}` : ''} — a confirmation has been emailed to ${ticket.email}. Please quote ${ticketNumber} in any follow-up.` },
    { status: 201, headers: CORS },
  )
}
