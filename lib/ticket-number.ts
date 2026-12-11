/**
 * Human ticket numbers (Wilson, 11 Dec 2026): every ticket gets a
 * TKT-XXXXXX number the customer can quote — emailed to them, shown in
 * the chat, shown to the agent, and shown in the Support queue.
 *
 * Stored in crm_tickets.ticket_number (migration 202612110008, file
 * only until Wilson approves applying it). Until then inserts fall back
 * gracefully: the number is written into the ticket description footer
 * and the chat system note, so it still displays everywhere and
 * duplicates are still prevented.
 */
import { randomBytes } from 'node:crypto'

// Unambiguous alphabet: no 0/O, 1/I/L confusion when read over the phone.
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const TICKET_NUMBER_PATTERN = /TKT-[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{6}/

export function generateTicketNumber(bytes: (size: number) => Buffer = randomBytes): string {
  const raw = bytes(6)
  let suffix = ''
  for (let i = 0; i < 6; i++) suffix += ALPHABET[raw[i] % ALPHABET.length]
  return `TKT-${suffix}`
}

export function parseTicketNumber(text: string | null | undefined): string | null {
  if (!text) return null
  return text.match(TICKET_NUMBER_PATTERN)?.[0] ?? null
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
}

export type TicketEmailInput = {
  ticketNumber: string
  workspaceName: string | null
  requesterName: string | null
  title: string
  source: 'chat' | 'public' | 'internal'
}

/** Beautiful confirmation email carrying the ticket number. */
export function buildTicketEmail(input: TicketEmailInput): { subject: string; html: string; text: string } {
  const workspace = input.workspaceName?.trim() || 'Alghahim Africa'
  const greeting = input.requesterName?.trim() ? `Hello ${input.requesterName.trim()},` : 'Hello,'
  const subject = `Your support ticket ${input.ticketNumber} — ${workspace}`
  const text = [
    greeting,
    '',
    `Your support ticket has been created${input.source === 'chat' ? ' from your website chat' : ''}.`,
    '',
    `Ticket number: ${input.ticketNumber}`,
    `Subject: ${input.title}`,
    '',
    'Please quote your ticket number in any follow-up so we can find your request quickly. We will reply to this email address.',
    '',
    'Warm regards,',
    'The Alghahim Africa team',
    '',
    'Reply to this email any time — it reaches us at info@alghahim.co.ke.',
  ].join('\n')
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#fff7ed;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#111827">
  <div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #fed7aa;border-radius:20px;overflow:hidden">
    <div style="background:linear-gradient(135deg,#ea580c,#c2410c);color:#ffffff;padding:24px 28px">
      <p style="margin:0;font-size:12px;letter-spacing:.14em;text-transform:uppercase;opacity:.9">${escapeHtml(workspace)} · Support</p>
      <h1 style="margin:8px 0 0;font-size:22px">Your ticket is confirmed</h1>
    </div>
    <div style="padding:28px">
      <p style="margin:0 0 16px">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 20px">Your support ticket has been created${input.source === 'chat' ? ' from your website chat' : ''}. Keep this number safe and quote it in any follow-up:</p>
      <div style="background:#fff7ed;border:1px dashed #ea580c;border-radius:16px;padding:20px;text-align:center;margin:0 0 20px">
        <p style="margin:0;font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#9a3412">Ticket number</p>
        <p style="margin:6px 0 0;font-size:30px;font-weight:800;letter-spacing:.06em;color:#c2410c">${escapeHtml(input.ticketNumber)}</p>
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:14px">
        <tr><td style="padding:8px 0;color:#6b7280;width:110px">Subject</td><td style="padding:8px 0;font-weight:600">${escapeHtml(input.title)}</td></tr>
        <tr><td style="padding:8px 0;color:#6b7280">Status</td><td style="padding:8px 0">Open — our team will reply to this email address.</td></tr>
      </table>
      <p style="margin:20px 0 0;color:#6b7280;font-size:13px">Just reply to this email if you need anything else — it reaches us at info@alghahim.co.ke.</p>
    </div>
  </div>
</body></html>`
  return { subject, html, text }
}

type InsertResult = { data: { id: string } | null; error: { code?: string; message?: string } | null }

/**
 * Insert a ticket with a unique human number. Retries on unique
 * violation with a fresh number; falls back to a description footer
 * when the ticket_number column does not exist yet (pre-migration).
 */
export async function insertTicketWithNumber(
  service: { from: (table: string) => any },
  row: Record<string, unknown>,
): Promise<{ ticket: { id: string } | null; ticketNumber: string; error: { code?: string; message?: string } | null }> {
  let ticketNumber = generateTicketNumber()
  for (let attempt = 0; attempt < 5; attempt++) {
    const result = (await service
      .from('crm_tickets')
      .insert({ ...row, ticket_number: ticketNumber })
      .select('id')
      .single()) as InsertResult
    if (!result.error && result.data) return { ticket: result.data, ticketNumber, error: null }
    const code = result.error?.code
    if (code === '23505') { ticketNumber = generateTicketNumber(); continue }
    if (code === '42703' || code === 'PGRST204') {
      const description = `${typeof row.description === 'string' ? row.description : ''}\n\nTicket number: ${ticketNumber}`.trim()
      const { conversation_id: _conversationId, ...legacyRow } = row
      const fallback = (await service
        .from('crm_tickets')
        .insert({ ...legacyRow, description })
        .select('id')
        .single()) as InsertResult
      return { ticket: fallback.data, ticketNumber, error: fallback.error }
    }
    return { ticket: null, ticketNumber, error: result.error }
  }
  return { ticket: null, ticketNumber, error: { message: 'Could not allocate a unique ticket number.' } }
}

export type TicketRowLike = {
  id: string
  ticket_number?: string | null
  description?: string | null
  [key: string]: unknown
}

/**
 * Backfill numbers for tickets created before ticket numbering
 * (Wilson, 11 Dec 2026 re-verify: old queue tickets showed no number
 * and the existing chat ticket had no banner). Assigns and persists a
 * unique TKT number to every row missing one; rows whose number only
 * exists in the description footer are promoted to the column.
 * Best-effort per row: a failure leaves that row unchanged.
 */
export async function ensureTicketNumbers<T extends TicketRowLike>(
  service: { from: (table: string) => any },
  tickets: T[],
): Promise<T[]> {
  const result: T[] = []
  for (const ticket of tickets) {
    const existing = ticket.ticket_number ?? parseTicketNumber(ticket.description)
    if (existing) {
      if (!ticket.ticket_number) {
        await service.from('crm_tickets').update({ ticket_number: existing })
          .eq('id', ticket.id).is('ticket_number', null)
      }
      result.push({ ...ticket, ticket_number: existing })
      continue
    }
    let assigned: string | null = null
    for (let attempt = 0; attempt < 5 && !assigned; attempt++) {
      const candidate = generateTicketNumber()
      const { error } = await service.from('crm_tickets')
        .update({ ticket_number: candidate })
        .eq('id', ticket.id).is('ticket_number', null)
      if (!error) assigned = candidate
      else if (error.code !== '23505') break
    }
    result.push({ ...ticket, ticket_number: assigned })
  }
  return result
}

/** System-note text that proves a chat ticket exists even without a number. */
export function chatTicketAlreadyCreated(bodies: (string | null | undefined)[]): boolean {
  return bodies.some((body) =>
    /support ticket has been created from this chat|ticket TKT-[A-Z0-9]{6} has been issued/i.test(body ?? ''))
}
