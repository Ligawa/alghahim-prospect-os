/**
 * Live chat (Phase 3 plan §3.4) — human-answered website chat.
 *
 * Ships DISABLED: a workspace must explicitly enable it AND name who
 * answers (§9 Q3) before the widget/endpoints accept anything. No
 * chatbot, no automated replies — the only system messages are honest
 * availability notices. The widget never claims a human is online; it
 * states the typical reply window and, outside set hours, takes a
 * message instead of promising a live reply.
 *
 * Tables: live_chat_conversations / live_chat_messages (migration
 * 202612110002, file only until Wilson approves applying it). Workspace
 * settings columns are appended to that same migration file, all
 * defaulting to off/unset. Transcripts are workspace-scoped only:
 * every query below filters by workspace_id, and the public endpoints
 * additionally require the conversation to belong to the workspace in
 * the request.
 *
 * Missed chats: no cron/scheduled sending (manual-sending rule). The
 * sweep runs opportunistically when the agent inbox loads and when a
 * visitor polls, creating one follow-up task per missed conversation
 * (deduped via task metadata), emailing the visitor only if they gave
 * an email, and emitting the chat_missed workflow hook.
 */
import type { SupabaseClient } from '@supabase/supabase-js'
import { emitChatEvent } from '@/lib/workflows'

export const MISSED_CHAT_MINUTES = 15
export const LIVE_CHAT_OUTCOMES = ['answered', 'converted_to_prospect', 'spam'] as const
export type LiveChatOutcome = (typeof LIVE_CHAT_OUTCOMES)[number]
export type LiveChatStatus = 'open' | 'waiting' | 'closed'

export type LiveChatHours = {
  /** 0 = Sunday … 6 = Saturday, in `timezone`. */
  days: number[]
  /** "HH:MM" 24h local. */
  start: string
  end: string
  timezone: string
}

export type LiveChatSettings = {
  enabled: boolean
  answererName: string | null
  hours: LiveChatHours | null
  replyWithinMinutes: number
}

/** Default state for every workspace: off, nobody named (§9 Q3/Q11). */
/** Susan's hours (Wilson, 11 Dec 2026): normal Kenyan working hours. */
export const SUSAN_CHAT_HOURS: LiveChatHours = {
  days: [1, 2, 3, 4, 5],
  start: '08:00',
  end: '17:00',
  timezone: 'Africa/Nairobi',
}

export function formatChatHours(hours: LiveChatHours): string {
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const days = [...hours.days].sort((a, b) => a - b)
  const label = days.length === 5 && days.every((day, i) => day === i + 1)
    ? 'Mon–Fri'
    : days.map((day) => names[day]).join(', ')
  const zone = hours.timezone === 'Africa/Nairobi' ? 'EAT' : hours.timezone
  return `${label} ${hours.start}–${hours.end} ${zone}`
}

export const DEFAULT_LIVE_CHAT_SETTINGS: LiveChatSettings = {
  enabled: false,
  answererName: null,
  hours: null,
  replyWithinMinutes: MISSED_CHAT_MINUTES,
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/

export function parseLiveChatHours(value: unknown): LiveChatHours | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const raw = value as Record<string, unknown>
  const days = Array.isArray(raw.days)
    ? [...new Set(raw.days.filter((d): d is number => Number.isInteger(d) && (d as number) >= 0 && (d as number) <= 6))]
    : []
  const start = typeof raw.start === 'string' && TIME_PATTERN.test(raw.start) ? raw.start : null
  const end = typeof raw.end === 'string' && TIME_PATTERN.test(raw.end) ? raw.end : null
  const timezone = typeof raw.timezone === 'string' && raw.timezone.trim() ? raw.timezone.trim() : 'Africa/Nairobi'
  if (!days.length || !start || !end || start >= end) return null
  try {
    new Intl.DateTimeFormat('en-GB', { timeZone: timezone })
  } catch {
    return null
  }
  return { days, start, end, timezone }
}

/** Settings from a workspaces row; missing columns/values mean disabled. */
export function liveChatSettingsFromRow(row: Record<string, unknown> | null | undefined): LiveChatSettings {
  if (!row) return { ...DEFAULT_LIVE_CHAT_SETTINGS }
  const minutes = Number(row.live_chat_reply_within_minutes)
  const answererName = typeof row.live_chat_answerer_name === 'string' && row.live_chat_answerer_name.trim()
    ? row.live_chat_answerer_name.trim()
    : null
  return {
    enabled: row.live_chat_enabled === true,
    answererName,
    // Susan answers Mon–Fri 08:00–17:00 EAT unless hours were set.
    hours: parseLiveChatHours(row.live_chat_hours)
      ?? (answererName?.toLowerCase() === 'susan' ? SUSAN_CHAT_HOURS : null),
    replyWithinMinutes: Number.isFinite(minutes) && minutes >= 1 && minutes <= 24 * 60
      ? Math.round(minutes)
      : MISSED_CHAT_MINUTES,
  }
}

/** Live only when enabled AND a named human answers. Never otherwise. */
export function isLiveChatActive(settings: LiveChatSettings): boolean {
  return settings.enabled && Boolean(settings.answererName)
}

export function validateLiveChatSettings(input: Partial<LiveChatSettings>): string | null {
  if (input.enabled && !input.answererName?.trim()) {
    return 'Name who answers website chat before enabling it. Chat nobody answers is worse than no chat.'
  }
  if (input.replyWithinMinutes !== undefined
    && (!Number.isFinite(input.replyWithinMinutes) || input.replyWithinMinutes < 1 || input.replyWithinMinutes > 24 * 60)) {
    return 'Reply window must be between 1 minute and 24 hours.'
  }
  return null
}

function localParts(now: Date, timezone: string): { day: number; minutes: number } {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: timezone, weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(now)
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  const day = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return { day, minutes: Number(get('hour')) * 60 + Number(get('minute')) }
}

export function isWithinChatHours(hours: LiveChatHours | null, now = new Date()): boolean {
  if (!hours) return false
  const { day, minutes } = localParts(now, hours.timezone)
  const [sh, sm] = hours.start.split(':').map(Number)
  const [eh, em] = hours.end.split(':').map(Number)
  return hours.days.includes(day) && minutes >= sh * 60 + sm && minutes < eh * 60 + em
}

export type ChatAvailability = {
  active: boolean
  withinHours: boolean
  /** Honest visitor-facing copy. Never claims anyone is online. */
  message: string
}

export function chatAvailability(settings: LiveChatSettings, now = new Date()): ChatAvailability {
  if (!isLiveChatActive(settings)) {
    return { active: false, withinHours: false, message: 'Website chat is not available right now. Please contact us by email instead.' }
  }
  const withinHours = isWithinChatHours(settings.hours, now)
  const window = settings.replyWithinMinutes >= 60
    ? `${Math.round(settings.replyWithinMinutes / 60)} hour${settings.replyWithinMinutes >= 120 ? 's' : ''}`
    : `${settings.replyWithinMinutes} minutes`
  if (!settings.hours) {
    return { active: true, withinHours: false, message: `Leave a message and we typically reply within ${window}.` }
  }
  const hoursLabel = formatChatHours(settings.hours)
  return withinHours
    ? { active: true, withinHours: true, message: `Typically replies within ${window}. ${settings.answererName} answers ${hoursLabel}.` }
    : { active: true, withinHours: false, message: `We are offline now, outside chat hours. ${settings.answererName} answers ${hoursLabel}. Leave a message with your email and we will reply when we are back.` }
}

export type VisitorMessageInput = { name?: unknown; email?: unknown; body?: unknown }

/** Visitor name/email optional (anonymous allowed); email validated if given. */
export function validateVisitorMessage(input: VisitorMessageInput):
  | { ok: true; name: string | null; email: string | null; body: string }
  | { ok: false; error: string } {
  const body = typeof input.body === 'string' ? input.body.trim() : ''
  if (!body || body.length > 4000) return { ok: false, error: 'Write a message of up to 4,000 characters.' }
  const name = typeof input.name === 'string' && input.name.trim() ? input.name.trim().slice(0, 120) : null
  const emailRaw = typeof input.email === 'string' ? input.email.trim().toLowerCase() : ''
  if (emailRaw && !EMAIL_PATTERN.test(emailRaw)) return { ok: false, error: 'That email address does not look valid. Leave it blank to chat anonymously.' }
  return { ok: true, name, email: emailRaw || null, body }
}

export type LiveChatConversation = {
  id: string
  workspace_id: string
  visitor_name: string | null
  visitor_email: string | null
  status: LiveChatStatus
  outcome: LiveChatOutcome | null
  prospect_lead_id: string | null
  started_at: string
  last_message_at: string
  closed_at: string | null
}

/** Inbox order: open first, then waiting, then closed; newest activity first. */
export function sortInbox<T extends Pick<LiveChatConversation, 'status' | 'last_message_at'>>(rows: T[]): T[] {
  const rank: Record<LiveChatStatus, number> = { open: 0, waiting: 1, closed: 2 }
  return [...rows].sort((a, b) => rank[a.status] - rank[b.status]
    || new Date(b.last_message_at).getTime() - new Date(a.last_message_at).getTime())
}

/**
 * Missed = visitor waiting with no agent reply for over the window.
 * Status flips to `waiting` on every visitor message and back to
 * `open` on agent reply, so waiting + stale last_message_at is exact.
 */
export function isMissedChat(
  conversation: Pick<LiveChatConversation, 'status' | 'last_message_at'>,
  now = new Date(),
  windowMinutes = MISSED_CHAT_MINUTES,
): boolean {
  return conversation.status === 'waiting'
    && now.getTime() - new Date(conversation.last_message_at).getTime() > windowMinutes * 60_000
}

/** Exact-email dedupe (Phase 1 rule): case-insensitive, no fuzzy match. */
export function matchProspectByEmail<T extends { lead_id: string; emails?: string[] | null }>(
  prospects: T[],
  email: string | null,
): T | null {
  if (!email) return null
  const target = email.trim().toLowerCase()
  return prospects.find((p) => (p.emails ?? []).some((e) => e.trim().toLowerCase() === target)) ?? null
}

/** Transcript scoping guard: a conversation is only visible to its workspace. */
export function conversationInWorkspace(
  conversation: Pick<LiveChatConversation, 'workspace_id'> | null | undefined,
  workspaceId: string,
): boolean {
  return Boolean(conversation && conversation.workspace_id === workspaceId)
}

export function liveChatWidgetSnippet(
  origin: string,
  workspaceId: string,
  position: 'left' | 'right' = 'left',
): string {
  return `<script src="${origin.replace(/\/$/, '')}/live-chat-widget.js" data-workspace-id="${workspaceId}" data-position="${position}" async></script>`
}

export const LIVE_CHAT_SETTINGS_COLUMNS =
  'live_chat_enabled, live_chat_answerer_name, live_chat_hours, live_chat_reply_within_minutes'

export async function loadLiveChatSettings(
  service: SupabaseClient,
  workspaceId: string,
): Promise<{ settings: LiveChatSettings; workspaceName: string | null; exists: boolean }> {
  const { data, error } = await service
    .from('workspaces')
    .select(`id, name, company_name, ${LIVE_CHAT_SETTINGS_COLUMNS}`)
    .eq('id', workspaceId)
    .maybeSingle()
  if (error || !data) {
    // Pre-migration the settings columns do not exist: chat stays off.
    const { data: bare } = await service.from('workspaces').select('id, name, company_name').eq('id', workspaceId).maybeSingle()
    return {
      settings: { ...DEFAULT_LIVE_CHAT_SETTINGS },
      workspaceName: (bare?.company_name as string) ?? (bare?.name as string) ?? null,
      exists: Boolean(bare),
    }
  }
  return {
    settings: liveChatSettingsFromRow(data as Record<string, unknown>),
    workspaceName: (data.company_name as string) ?? (data.name as string) ?? null,
    exists: true,
  }
}

export type MissedChatDeps = {
  /** Injected so tests mock it; production passes the Resend sender. */
  sendVisitorEmail?: (input: { to: string; workspaceName: string | null; conversationId: string }) => Promise<void>
  now?: Date
}

/**
 * Opportunistic missed-chat sweep for one workspace (no cron). Creates
 * at most one task per conversation, emails the visitor only when an
 * email was given, emits chat_missed. Returns conversations handled.
 */
export async function processMissedChats(
  service: SupabaseClient,
  workspaceId: string,
  deps: MissedChatDeps = {},
): Promise<string[]> {
  const now = deps.now ?? new Date()
  const { data: waiting } = await service
    .from('live_chat_conversations')
    .select('id, workspace_id, visitor_name, visitor_email, status, outcome, prospect_lead_id, last_message_at')
    .eq('workspace_id', workspaceId)
    .eq('status', 'waiting')
    .limit(50)
  const candidates = ((waiting ?? []) as (LiveChatConversation & { outcome?: string | null })[])
    .filter((c) => isMissedChat(c, now) && !c.outcome)
  if (!candidates.length) return []
  // Root-cause fix (Wilson, 11 Dec 2026): every visitor message flips the
  // conversation back to 'waiting' — including a final "thank you" after
  // Susan already answered. Status alone therefore cannot mean "missed":
  // a chat an agent has ever replied to is answered, never missed, and
  // must not get the sorry-we-missed-you email when it ends.
  const { data: agentMessages } = await service
    .from('live_chat_messages')
    .select('conversation_id')
    .eq('workspace_id', workspaceId)
    .eq('sender', 'agent')
    .in('conversation_id', candidates.map((c) => c.id))
    .limit(500)
  const answered = new Set((agentMessages ?? []).map((m) => m.conversation_id as string))
  const missed = candidates.filter((c) => !answered.has(c.id))
  if (!missed.length) return []

  const { data: members } = await service
    .from('workspace_members')
    .select('user_id, role')
    .eq('workspace_id', workspaceId)
  const assignee = (members ?? []).find((m) => m.role === 'workspace_admin')?.user_id
    ?? (members ?? [])[0]?.user_id
  if (!assignee) return []

  const { workspaceName } = await loadLiveChatSettings(service, workspaceId)
  const handled: string[] = []
  for (const conversation of missed) {
    const { data: existing } = await service
      .from('tasks')
      .select('id')
      .eq('workspace_id', workspaceId)
      .eq('task_type', 'live_chat_missed')
      .eq('metadata->>conversation_id', conversation.id)
      .limit(1)
      .maybeSingle()
    if (existing) continue
    const { error } = await service.from('tasks').insert({
      title: 'Reply to website chat',
      description: `A website visitor${conversation.visitor_name ? ` (${conversation.visitor_name})` : ''} has waited over ${MISSED_CHAT_MINUTES} minutes for a chat reply.`,
      status: 'todo',
      priority: 'high',
      task_type: 'live_chat_missed',
      workspace_id: workspaceId,
      lead_id: conversation.prospect_lead_id,
      created_by: assignee,
      assigned_to: assignee,
      metadata: { conversation_id: conversation.id, source: 'live_chat' },
    })
    if (error) {
      console.error('[live-chat] missed-chat task failed', error)
      continue
    }
    handled.push(conversation.id)
    if (conversation.visitor_email && deps.sendVisitorEmail) {
      try {
        await deps.sendVisitorEmail({ to: conversation.visitor_email, workspaceName, conversationId: conversation.id })
      } catch (reason) {
        console.error('[live-chat] missed-chat visitor email failed', reason)
      }
    }
    await emitChatEvent(service, 'chat_missed', {
      workspaceId, userId: assignee, leadId: conversation.prospect_lead_id,
      facts: { has_email: Boolean(conversation.visitor_email) },
    })
  }
  return handled
}

export type ClaimState = {
  claimed: boolean
  mine: boolean
  assigneeName: string | null
  /** Button/banner label; Claim is only offered while unclaimed. */
  label: string
  showClaimButton: boolean
}

/**
 * Claim presentation (Wilson, 11 Dec 2026): once claimed the Claim
 * button must disappear and the assignee must be named — previously
 * the button rendered unconditionally, so claiming looked broken.
 */
export function claimState(
  conversation: { assigned_to?: string | null; status?: string } | null | undefined,
  currentUserId: string | null | undefined,
  team: { userId: string; name: string }[] = [],
): ClaimState {
  const assignee = conversation?.assigned_to ?? null
  if (!assignee) {
    return {
      claimed: false, mine: false, assigneeName: null,
      label: 'Unclaimed — claim this chat to respond',
      showClaimButton: conversation?.status !== 'closed',
    }
  }
  const mine = Boolean(currentUserId) && assignee === currentUserId
  const assigneeName = team.find((m) => m.userId === assignee)?.name ?? 'a team member'
  return {
    claimed: true, mine, assigneeName,
    label: mine ? 'Claimed by you' : `Claimed by ${assigneeName}`,
    showClaimButton: false,
  }
}
