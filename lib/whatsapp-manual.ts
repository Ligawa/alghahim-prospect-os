/**
 * Manual WhatsApp inbox — pure guardrails (no I/O).
 *
 * Wilson's direction (16 Dec 2026): a workspace manager/admin connects the
 * workspace's WhatsApp account as a linked device (QR scan, like WhatsApp
 * Web); every workspace member can then read the shared inbox and chat
 * manually from inside Prospect OS through that one connected number. There is NO automation: no bulk sending, no sequences, no scheduled
 * or triggered messages, no auto-replies. Every outbound message is typed by
 * a human and sent one at a time from the composer.
 *
 * Honest risk note (also shown in the UI): a linked-device connection made
 * by a third-party client is not an official WhatsApp integration. WhatsApp
 * may restrict or ban numbers it detects using unofficial clients, and cold
 * outreach to people who report/block raises that risk. Manual, human-paced,
 * one-to-one use lowers the risk; it does not remove it. The official
 * alternative is the WhatsApp Business Platform (Cloud API) with opt-in.
 */

export const WHATSAPP_MANUAL_WARNING =
  'Connecting links this workspace\'s WhatsApp number as a linked device, like WhatsApp Web. ' +
  'Every member of the workspace will be able to read these chats and send manual messages ' +
  'from this number, and each send is recorded against the member who sent it. ' +
  'This is not an official WhatsApp integration: WhatsApp can restrict or ban numbers ' +
  'it detects using unofficial clients, especially for bulk or cold outreach. ' +
  'Prospect OS only supports manual, one-to-one chatting here — no automation, no bulk sending. ' +
  'Use a number the business can afford to lose, and only message people who expect to hear from you.'

/** Roles allowed to connect/disconnect the shared workspace channel. */
export const WHATSAPP_CHANNEL_MANAGER_ROLES = [
  'workspace_admin', 'workspace_owner', 'manager', 'admin', 'owner',
] as const

export function canManageWhatsAppChannel(role: unknown): boolean {
  return typeof role === 'string'
    && (WHATSAPP_CHANNEL_MANAGER_ROLES as readonly string[]).includes(role.toLowerCase())
}

/** One linked-device session per workspace — the shared channel. */
export function whatsappChannelSessionKey(workspaceId: string): string {
  return `workspace:${workspaceId}`
}

/**
 * Workspace id from a worker session key. Accepts the shared
 * `workspace:<id>` form and the legacy per-user `<workspaceId>:<userId>`
 * form from PR #104 so in-flight worker events still land correctly.
 */
export function workspaceIdFromWhatsAppSessionKey(sessionKey: unknown): string | null {
  if (typeof sessionKey !== 'string') return null
  const [first, second] = sessionKey.split(':')
  if (first === 'workspace') return second || null
  return first || null
}

/** Hard caps that keep this manual-only. Enforced server-side, not just in UI. */
export const WHATSAPP_MANUAL_LIMITS = {
  /** Minimum seconds between two sends from the same connected number. */
  minSecondsBetweenSends: 5,
  /** Max manual sends per connected number per rolling hour. */
  maxSendsPerHour: 60,
  /** Max characters in one manually typed message. */
  maxMessageLength: 4096,
} as const

export type WhatsAppSessionStatus =
  | 'not_configured' // worker env not set — feature honestly unavailable
  | 'disconnected'
  | 'awaiting_qr'
  | 'connecting'
  | 'connected'
  | 'logged_out'

export type WhatsAppChat = {
  jid: string
  name: string | null
  phone: string | null
  lastMessageAt: string | null
  lastMessage?: string | null
  unreadCount: number
}

export type WhatsAppMessage = {
  id: string
  chatJid: string
  fromMe: boolean
  body: string
  sentAt: string
}

/** Normalise a phone number to digits-only international form, or null. */
export function normalizeWhatsAppPhone(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const digits = input.replace(/[^\d]/g, '')
  if (digits.length < 9 || digits.length > 15) return null
  return digits
}

export function phoneToJid(phone: string): string {
  return `${phone}@s.whatsapp.net`
}

export function jidToPhone(jid: string): string | null {
  const match = /^(\d{9,15})@s\.whatsapp\.net$/.exec(jid)
  return match ? match[1] : null
}

export type ManualSendInput = {
  phone?: unknown
  body?: unknown
  /** Must be literally true: a human typed this and pressed send. */
  humanInitiated?: unknown
  /** Any automation-shaped fields are rejected outright. */
  [key: string]: unknown
}

const AUTOMATION_FIELDS = [
  'recipients', 'phones', 'bulk', 'campaignId', 'sequenceId', 'templateId',
  'scheduledAt', 'schedule', 'autoReply', 'automation', 'broadcast',
] as const

export type ManualSendValidation =
  | { ok: true; phone: string; chatJid: string | null; body: string }
  | { ok: false; error: string }

/**
 * Validate one manual send. Rejects anything that smells like automation:
 * multiple recipients, templates, scheduling, campaigns or sequences.
 */
export function validateManualSend(input: ManualSendInput): ManualSendValidation {
  for (const field of AUTOMATION_FIELDS) {
    if (input[field] !== undefined && input[field] !== null && input[field] !== false) {
      return { ok: false, error: 'WhatsApp in Prospect OS is manual only — bulk, scheduled, template and automated sending are not supported.' }
    }
  }
  if (input.humanInitiated !== true) {
    return { ok: false, error: 'Messages must be typed and sent manually by a person.' }
  }
  // Existing chats may be addressed by LID with no phone number exposed;
  // sending to that chat JID directly is the only working route.
  const chatJid = typeof input.chatJid === 'string' && /^\d+@(s\.whatsapp\.net|lid)$/.test(input.chatJid)
    ? input.chatJid : null
  const phone = normalizeWhatsAppPhone(input.phone) ?? (chatJid ? jidToPhone(chatJid) : null) ?? (chatJid ? chatJid.split('@')[0] : null)
  if (!phone) return { ok: false, error: 'Enter a valid phone number with country code.' }
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!body) return { ok: false, error: 'Type a message first.' }
  if (body.length > WHATSAPP_MANUAL_LIMITS.maxMessageLength) {
    return { ok: false, error: `Messages are limited to ${WHATSAPP_MANUAL_LIMITS.maxMessageLength} characters.` }
  }
  return { ok: true, phone, chatJid, body }
}

/**
 * "Is this number on WhatsApp?" verification (Wilson, 16 Dec 2026).
 *
 * A member may manually check ONE prospect number at a time through the
 * connected workspace channel (Baileys `onWhatsApp`), and the CRM shows a
 * badge with the result. This is presence probing, so it is deliberately
 * NOT automated: no bulk/list checks, no check-on-search or check-on-render,
 * a human must press the button for each number, checks are paced and
 * capped per workspace, and a fresh cached result is reused instead of
 * asking WhatsApp again. Mass-checking numbers is exactly the behaviour
 * that gets linked-device numbers restricted/banned.
 */
export const WHATSAPP_CHECK_LIMITS = {
  /** Minimum seconds between two presence checks in one workspace. */
  minSecondsBetweenChecks: 10,
  /** Max presence checks per workspace per rolling hour. */
  maxChecksPerHour: 30,
  /** A cached result younger than this is shown without re-checking. */
  cacheHours: 24,
} as const

export type WhatsAppPresence = 'on_whatsapp' | 'not_on_whatsapp' | 'unknown'

export type WhatsAppVerification = {
  presence: WhatsAppPresence
  /** ISO timestamp of the check, or null when never checked. */
  checkedAt: string | null
  /** True when the cached result is still within the cache window. */
  fresh: boolean
}

export function whatsappPresenceFromExists(exists: unknown): WhatsAppPresence {
  if (exists === true) return 'on_whatsapp'
  if (exists === false) return 'not_on_whatsapp'
  return 'unknown'
}

export function isWhatsAppCheckFresh(checkedAtMs: number, nowMs: number): boolean {
  return nowMs - checkedAtMs < WHATSAPP_CHECK_LIMITS.cacheHours * 60 * 60 * 1000
}

export type WhatsAppCheckValidation =
  | { ok: true; phone: string }
  | { ok: false; error: string }

/**
 * Validate one manual presence check. Same anti-automation rules as sends:
 * one number, human-initiated, no bulk/list/template/schedule fields.
 */
export function validateWhatsAppCheck(input: ManualSendInput): WhatsAppCheckValidation {
  for (const field of AUTOMATION_FIELDS) {
    if (input[field] !== undefined && input[field] !== null && input[field] !== false) {
      return { ok: false, error: 'WhatsApp checks in Prospect OS are manual only — one number at a time, no bulk checking.' }
    }
  }
  if (input.humanInitiated !== true) {
    return { ok: false, error: 'WhatsApp checks must be started manually by a person.' }
  }
  // Existing chats may be addressed by LID with no phone number exposed;
  // sending to that chat JID directly is the only working route.
  const chatJid = typeof input.chatJid === 'string' && /^\d+@(s\.whatsapp\.net|lid)$/.test(input.chatJid)
    ? input.chatJid : null
  const phone = normalizeWhatsAppPhone(input.phone) ?? (chatJid ? jidToPhone(chatJid) : null) ?? (chatJid ? chatJid.split('@')[0] : null)
  if (!phone) return { ok: false, error: 'Enter a valid phone number with country code.' }
  return { ok: true, phone }
}

/**
 * Rate-limit check from recent presence-check timestamps (ms). Returns an
 * error string when the manual caps are hit, otherwise null.
 */
export function whatsappCheckRateError(recentCheckTimesMs: number[], nowMs: number): string | null {
  const sorted = [...recentCheckTimesMs].sort((a, b) => b - a)
  const last = sorted[0]
  if (last !== undefined && nowMs - last < WHATSAPP_CHECK_LIMITS.minSecondsBetweenChecks * 1000) {
    return 'Please wait a few seconds between WhatsApp checks.'
  }
  const inLastHour = sorted.filter((t) => nowMs - t < 60 * 60 * 1000).length
  if (inLastHour >= WHATSAPP_CHECK_LIMITS.maxChecksPerHour) {
    return 'Hourly WhatsApp-check limit reached for this workspace. Try again later.'
  }
  return null
}

/**
 * Rate-limit check from recent send timestamps (ms). Returns an error string
 * when the manual caps are hit, otherwise null.
 */
export function manualSendRateError(recentSendTimesMs: number[], nowMs: number): string | null {
  const sorted = [...recentSendTimesMs].sort((a, b) => b - a)
  const last = sorted[0]
  if (last !== undefined && nowMs - last < WHATSAPP_MANUAL_LIMITS.minSecondsBetweenSends * 1000) {
    return 'Please wait a few seconds between messages.'
  }
  const inLastHour = sorted.filter((t) => nowMs - t < 60 * 60 * 1000).length
  if (inLastHour >= WHATSAPP_MANUAL_LIMITS.maxSendsPerHour) {
    return 'Hourly manual-send limit reached for this number. Try again later.'
  }
  return null
}
