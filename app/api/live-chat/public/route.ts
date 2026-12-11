import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { sendResendEmail } from '@/lib/resend'
import { emitChatEvent } from '@/lib/workflows'
import { recordActivityEvent } from '@/lib/activity-events'
import {
  chatAvailability,
  conversationInWorkspace,
  isLiveChatActive,
  loadLiveChatSettings,
  matchProspectByEmail,
  processMissedChats,
  validateVisitorMessage,
} from '@/lib/live-chat'

export const dynamic = 'force-dynamic'

/**
 * Public website-chat endpoints (§3.4). No visitor sign-in; name/email
 * optional (anonymous allowed). Refuses when the workspace has not
 * enabled chat with a named answerer — ships disabled by default.
 * Writes go through the service client after validation + rate limit
 * (migration precedent: no anon policies). CORS is open because the
 * widget runs on the customer's own site; the workspace id in the
 * snippet is not a secret, and conversations are only readable with
 * their unguessable id + matching workspace.
 */
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
}
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i

// Simple per-IP+workspace rate limit (in-memory; best-effort per instance).
const hits = new Map<string, number[]>()
function rateLimited(key: string, max = 30, windowMs = 60_000): boolean {
  const now = Date.now()
  const recent = (hits.get(key) ?? []).filter((t) => now - t < windowMs)
  recent.push(now)
  hits.set(key, recent)
  return recent.length > max
}
function clientKey(request: Request, workspaceId: string) {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  return `${workspaceId}:${ip}`
}

const SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'
async function missedEmail(input: { to: string; workspaceName: string | null; conversationId: string }) {
  const name = input.workspaceName ?? 'The team'
  const text = `Thanks for your website chat message to ${name}. Sorry we missed you — a person will reply to this email address as soon as they can.`
  await sendResendEmail(
    { from: SENDER, to: [input.to], subject: `Sorry we missed your chat — ${name}`, html: `<p>${text}</p>`, text },
    `live-chat-missed-${input.conversationId}`,
  )
}

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS })
}

/** Widget config (no conversationId) or message poll (with one). */
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId') ?? ''
  const conversationId = params.get('conversationId')
  if (!UUID.test(workspaceId)) return NextResponse.json({ error: 'Invalid workspace.' }, { status: 400, headers: CORS })
  const service = createServiceClient()
  const { settings, workspaceName, exists } = await loadLiveChatSettings(service, workspaceId)
  if (!exists) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404, headers: CORS })
  const availability = chatAvailability(settings)
  if (!conversationId) {
    return NextResponse.json(
      { enabled: availability.active, withinHours: availability.withinHours, message: availability.message, workspaceName, answererName: settings.answererName, replyWithinMinutes: settings.replyWithinMinutes },
      { headers: CORS },
    )
  }
  if (!UUID.test(conversationId)) return NextResponse.json({ error: 'Invalid conversation.' }, { status: 400, headers: CORS })
  if (rateLimited(clientKey(request, workspaceId), 120)) {
    return NextResponse.json({ error: 'Too many requests.' }, { status: 429, headers: CORS })
  }
  // Opportunistic missed-chat sweep (no cron): a waiting visitor past
  // the window gets a follow-up task + email-if-given.
  if (availability.active) await processMissedChats(service, workspaceId, { sendVisitorEmail: missedEmail })
  let conversation: { id: string; workspace_id: string; status: string; outcome: string | null; agent_typing_at?: string | null } | null = null
  {
    const withTyping = await service
      .from('live_chat_conversations')
      .select('id, workspace_id, status, outcome, agent_typing_at')
      .eq('id', conversationId)
      .maybeSingle()
    if (!withTyping.error) conversation = withTyping.data
    else {
      const basic = await service
        .from('live_chat_conversations')
        .select('id, workspace_id, status, outcome')
        .eq('id', conversationId)
        .maybeSingle()
      conversation = basic.data
    }
  }
  if (!conversationInWorkspace(conversation, workspaceId)) {
    return NextResponse.json({ error: 'Conversation not found.' }, { status: 404, headers: CORS })
  }
  const since = params.get('since')
  let query = service
    .from('live_chat_messages')
    .select('id, sender, body, created_at')
    .eq('conversation_id', conversationId)
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
    .limit(200)
  if (since) query = query.gt('created_at', since)
  const { data: messages } = await query
  return NextResponse.json(
    {
      status: conversation!.status, outcome: conversation!.outcome, message: availability.message, messages: messages ?? [],
      // Agent typing heartbeat (fresh < 6s). False until migration
      // 202612110008 adds the column — never an error for the visitor.
      agentTyping: Boolean(conversation!.agent_typing_at && Date.now() - Date.parse(conversation!.agent_typing_at) < 6000),
    },
    { headers: CORS },
  )
}

/** Start a conversation (no conversationId) or add a visitor message. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  if (!UUID.test(workspaceId)) return NextResponse.json({ error: 'Invalid workspace.' }, { status: 400, headers: CORS })
  // Visitor typing heartbeat: lightweight, its own generous limit, and
  // best-effort — a missing column (pre-migration) is a silent no-op.
  if (body.action === 'typing') {
    const typingConversationId = typeof body.conversationId === 'string' ? body.conversationId : ''
    if (!UUID.test(typingConversationId)) return NextResponse.json({ error: 'Invalid conversation.' }, { status: 400, headers: CORS })
    if (rateLimited(`${clientKey(request, workspaceId)}:typing`, 60)) return NextResponse.json({ ok: true }, { headers: CORS })
    await createServiceClient().from('live_chat_conversations')
      .update({ visitor_typing_at: new Date().toISOString() })
      .eq('id', typingConversationId).eq('workspace_id', workspaceId)
    return NextResponse.json({ ok: true }, { headers: CORS })
  }
  if (rateLimited(clientKey(request, workspaceId))) {
    return NextResponse.json({ error: 'Too many messages. Please wait a minute.' }, { status: 429, headers: CORS })
  }
  const service = createServiceClient()
  const { settings, workspaceName, exists } = await loadLiveChatSettings(service, workspaceId)
  if (!exists) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404, headers: CORS })
  const availability = chatAvailability(settings)
  if (!isLiveChatActive(settings)) {
    return NextResponse.json(
      { enabled: false, error: availability.message },
      { status: 403, headers: CORS },
    )
  }
  const validated = validateVisitorMessage(body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: 400, headers: CORS })
  const nowIso = new Date().toISOString()
  const conversationId = typeof body.conversationId === 'string' ? body.conversationId : null

  if (conversationId) {
    if (!UUID.test(conversationId)) return NextResponse.json({ error: 'Invalid conversation.' }, { status: 400, headers: CORS })
    const { data: conversation } = await service
      .from('live_chat_conversations')
      .select('id, workspace_id, status, visitor_email')
      .eq('id', conversationId)
      .maybeSingle()
    if (!conversationInWorkspace(conversation, workspaceId)) {
      return NextResponse.json({ error: 'Conversation not found.' }, { status: 404, headers: CORS })
    }
    if (conversation!.status === 'closed') {
      return NextResponse.json({ error: 'This conversation is closed. Start a new chat to message again.' }, { status: 409, headers: CORS })
    }
    const { error } = await service.from('live_chat_messages').insert({
      conversation_id: conversationId, workspace_id: workspaceId, sender: 'visitor', body: validated.body,
    })
    if (error) return NextResponse.json({ error: 'Message could not be sent.' }, { status: 500, headers: CORS })
    await service.from('live_chat_conversations').update({
      status: 'waiting',
      last_message_at: nowIso,
      ...(validated.email && !conversation!.visitor_email ? { visitor_email: validated.email } : {}),
      ...(validated.name ? { visitor_name: validated.name } : {}),
    }).eq('id', conversationId).eq('workspace_id', workspaceId)
    return NextResponse.json({ ok: true, conversationId, message: availability.message }, { headers: CORS })
  }

  // New conversation. Link to a saved prospect by exact email only.
  let prospectLeadId: string | null = null
  if (validated.email) {
    const { data: members } = await service.from('workspace_members').select('user_id').eq('workspace_id', workspaceId)
    const userIds = (members ?? []).map((m) => m.user_id)
    if (userIds.length) {
      const { data: prospects } = await service
        .from('saved_leads')
        .select('lead_id, emails')
        .in('user_id', userIds)
        .contains('emails', [validated.email])
        .limit(20)
      prospectLeadId = matchProspectByEmail(prospects ?? [], validated.email)?.lead_id ?? null
    }
  }
  const { data: conversation, error } = await service.from('live_chat_conversations').insert({
    workspace_id: workspaceId,
    visitor_name: validated.name,
    visitor_email: validated.email,
    status: 'waiting',
    prospect_lead_id: prospectLeadId,
    started_at: nowIso,
    last_message_at: nowIso,
  }).select('id').single()
  if (error || !conversation) {
    return NextResponse.json({ error: 'Chat could not be started. Live chat may not be switched on yet.' }, { status: 503, headers: CORS })
  }
  await service.from('live_chat_messages').insert([
    { conversation_id: conversation.id, workspace_id: workspaceId, sender: 'visitor', body: validated.body },
    // Honest availability notice — not a chatbot reply, no human claimed online.
    { conversation_id: conversation.id, workspace_id: workspaceId, sender: 'system', body: availability.message },
  ])
  if (prospectLeadId) {
    await recordActivityEvent(service, {
      leadId: prospectLeadId,
      workspaceId,
      eventType: 'live_chat_started',
      summary: `Website chat started${validated.name ? ` by ${validated.name}` : ''}.`,
      details: { source: 'live_chat', conversation_id: conversation.id },
    })
  }
  const { data: members } = await service.from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId)
  const actor = (members ?? []).find((m) => m.role === 'workspace_admin')?.user_id ?? (members ?? [])[0]?.user_id
  if (actor) {
    await emitChatEvent(service, 'chat_started', {
      workspaceId, userId: actor, leadId: prospectLeadId,
      facts: { has_email: Boolean(validated.email) },
    })
  }
  return NextResponse.json(
    { ok: true, conversationId: conversation.id, workspaceName, message: availability.message },
    { status: 201, headers: CORS },
  )
}
