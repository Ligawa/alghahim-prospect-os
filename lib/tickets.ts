/**
 * Public support ticketing (Wilson, 11 Dec 2026): every workspace gets
 * a shareable support link and an embed snippet for its own website,
 * so customers can create tickets that land in the Support queue.
 *
 * The workspace id in the link/snippet is a scope identifier, not a
 * secret (same precedent as the live-chat widget). Spam protection:
 * mandatory consent, a honeypot field, length validation and a
 * per-IP+workspace rate limit in the public route. Requester fields
 * need migration 202612110007 (file only until Wilson approves
 * applying it); the public route answers 503 until then.
 */

export const TICKET_CATEGORIES = ['General', 'Billing', 'Technical', 'Account', 'Other'] as const
export type TicketCategory = (typeof TICKET_CATEGORIES)[number]

export const TICKET_CONSENT_TEXT = 'I agree to be contacted about this support request.'

export type PublicTicketInput = {
  name?: unknown
  email?: unknown
  subject?: unknown
  category?: unknown
  message?: unknown
  consent?: unknown
  /** Honeypot: humans leave it empty. */
  website?: unknown
}

export type ValidPublicTicket = {
  name: string
  email: string
  subject: string
  category: TicketCategory
  message: string
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A filled honeypot means a bot: the route answers as if it worked. */
export function isHoneypotFilled(input: PublicTicketInput): boolean {
  return typeof input.website === 'string' && input.website.trim().length > 0
}

export function validatePublicTicket(
  input: PublicTicketInput,
): { ok: true; ticket: ValidPublicTicket } | { ok: false; error: string } {
  const name = typeof input.name === 'string' ? input.name.trim() : ''
  const email = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  const subject = typeof input.subject === 'string' ? input.subject.trim() : ''
  const message = typeof input.message === 'string' ? input.message.trim() : ''
  const category = TICKET_CATEGORIES.includes(input.category as TicketCategory)
    ? (input.category as TicketCategory)
    : 'General'
  if (name.length < 1 || name.length > 120) return { ok: false, error: 'Please give your name.' }
  if (!EMAIL_PATTERN.test(email) || email.length > 254) {
    return { ok: false, error: 'Please give a valid email so we can reply to your ticket.' }
  }
  if (subject.length < 3 || subject.length > 200) {
    return { ok: false, error: 'Give your ticket a subject of 3–200 characters.' }
  }
  if (message.length < 5 || message.length > 5000) {
    return { ok: false, error: 'Describe the issue in 5–5,000 characters.' }
  }
  if (input.consent !== true) {
    return { ok: false, error: `Please tick the consent box: "${TICKET_CONSENT_TEXT}"` }
  }
  return { ok: true, ticket: { name, email, subject, category, message } }
}

/** Shareable public support link for a workspace. */
export function ticketShareLink(origin: string, workspaceId: string): string {
  return `${origin.replace(/\/$/, '')}/support/${workspaceId}`
}

/** Embed snippet clients paste into their website for ticket creation. */
export function ticketEmbedSnippet(origin: string, workspaceId: string, position: 'left' | 'right' = 'right'): string {
  return `<script src="${origin.replace(/\/$/, '')}/ticket-widget.js" data-workspace-id="${workspaceId}" data-position="${position}" async></script>`
}

export type TicketStatus = 'open' | 'in_progress' | 'waiting' | 'resolved'

/** Queue groupings Wilson asked for: open / pending / resolved. */
export function ticketStatusGroup(status: TicketStatus): 'open' | 'pending' | 'resolved' {
  if (status === 'resolved') return 'resolved'
  if (status === 'open') return 'open'
  return 'pending'
}
