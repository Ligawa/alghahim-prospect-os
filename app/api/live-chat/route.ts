import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { recordAuditEvent } from '@/lib/audit'
import { sendResendEmail } from '@/lib/resend'
import { recordActivityEvent } from '@/lib/activity-events'
import {
  LIVE_CHAT_OUTCOMES,
  chatAvailability,
  isLiveChatActive,
  liveChatWidgetSnippet,
  loadLiveChatSettings,
  matchProspectByEmail,
  parseLiveChatHours,
  processMissedChats,
  sortInbox,
  validateLiveChatSettings,
  type LiveChatSettings,
} from '@/lib/live-chat'

export const dynamic = 'force-dynamic'

/**
 * Agent inbox + settings for live chat (§3.4). Workspace-scoped: every
 * query filters by the authorized workspace, so transcripts are only
 * visible to the workspace that owns them. Ships disabled — settings
 * default off and enabling requires a named answerer.
 */
const ADMIN_ROLES = new Set(['workspace_admin', 'workspace_owner', 'admin', 'owner'])
const SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'

async function missedEmail(input: { to: string; workspaceName: string | null; conversationId: string }) {
  const name = input.workspaceName ?? 'The team'
  const text = `Thanks for your website chat message to ${name}. Sorry we missed you — a person will reply to this email address as soon as they can.`
  await sendResendEmail(
    { from: SENDER, to: [input.to], subject: `Sorry we missed your chat — ${name}`, html: `<p>${text}</p>`, text },
    `live-chat-missed-${input.conversationId}`,
  )
}

/** Inbox (open → waiting → closed) + settings + widget snippet. */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId') ?? ''
  const auth = await authorizeWorkspace(workspaceId)
  if ('response' in auth) return auth.response
  const { settings } = await loadLiveChatSettings(auth.service, workspaceId)
  // Opportunistic missed-chat sweep on inbox load (no cron).
  if (isLiveChatActive(settings)) {
    await processMissedChats(auth.service, workspaceId, { sendVisitorEmail: missedEmail })
  }
  const { data: conversations, error } = await auth.service
    .from('live_chat_conversations')
    .select('id, workspace_id, visitor_name, visitor_email, status, outcome, prospect_lead_id, started_at, last_message_at, closed_at')
    .eq('workspace_id', workspaceId)
    .order('last_message_at', { ascending: false })
    .limit(200)
  const conversationId = new URL(request.url).searchParams.get('conversationId')
  let messages: unknown[] = []
  if (conversationId) {
    const { data } = await auth.service
      .from('live_chat_messages')
      .select('id, conversation_id, sender, body, created_at')
      .eq('conversation_id', conversationId)
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true })
      .limit(500)
    messages = data ?? []
  }
  return NextResponse.json({
    settings,
    availability: chatAvailability(settings),
    snippet: liveChatWidgetSnippet(new URL(request.url).origin, workspaceId),
    // Pre-migration the tables do not exist yet; inbox reads empty and
    // settings stay disabled rather than erroring the whole view.
    conversations: error ? [] : sortInbox(conversations ?? []),
    messages,
    migrationApplied: !error,
  })
}

/** Agent actions: reply, close (one-line outcome), convert to prospect. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response
  const conversationId = typeof body.conversationId === 'string' ? body.conversationId : ''
  const { data: conversation } = await auth.service
    .from('live_chat_conversations')
    .select('id, workspace_id, visitor_name, visitor_email, status, prospect_lead_id')
    .eq('id', conversationId)
    .eq('workspace_id', workspaceId)
    .maybeSingle()
  if (!conversation) return NextResponse.json({ error: 'Conversation not found in this workspace.' }, { status: 404 })
  const nowIso = new Date().toISOString()

  if (body.action === 'reply') {
    const text = typeof body.body === 'string' ? body.body.trim() : ''
    if (!text || text.length > 4000) return NextResponse.json({ error: 'Write a reply of up to 4,000 characters.' }, { status: 400 })
    if (conversation.status === 'closed') return NextResponse.json({ error: 'This conversation is closed.' }, { status: 409 })
    const { error } = await auth.service.from('live_chat_messages').insert({
      conversation_id: conversationId, workspace_id: workspaceId, sender: 'agent', body: text,
    })
    if (error) return NextResponse.json({ error: 'Reply could not be saved.' }, { status: 500 })
    await auth.service.from('live_chat_conversations')
      .update({ status: 'open', last_message_at: nowIso })
      .eq('id', conversationId).eq('workspace_id', workspaceId)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'close') {
    const outcome = typeof body.outcome === 'string' ? body.outcome : ''
    if (!(LIVE_CHAT_OUTCOMES as readonly string[]).includes(outcome)) {
      return NextResponse.json({ error: 'Choose a one-line outcome: answered, converted to prospect, or spam.' }, { status: 400 })
    }
    await auth.service.from('live_chat_conversations')
      .update({ status: 'closed', outcome, closed_at: nowIso })
      .eq('id', conversationId).eq('workspace_id', workspaceId)
    if (conversation.prospect_lead_id) {
      await recordActivityEvent(auth.service, {
        leadId: conversation.prospect_lead_id,
        workspaceId,
        eventType: 'live_chat_closed',
        summary: `Website chat closed (${outcome.replaceAll('_', ' ')}).`,
        actorId: auth.user.id,
        details: { source: 'live_chat', conversation_id: conversationId },
      })
    }
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'convert') {
    // Exact-email dedupe first (Phase 1 rule); only create when no match.
    const email = conversation.visitor_email?.trim().toLowerCase() ?? null
    if (conversation.prospect_lead_id) {
      return NextResponse.json({ ok: true, leadId: conversation.prospect_lead_id, alreadyLinked: true })
    }
    const { data: members } = await auth.service.from('workspace_members').select('user_id').eq('workspace_id', workspaceId)
    const userIds = (members ?? []).map((m) => m.user_id)
    if (email && userIds.length) {
      const { data: prospects } = await auth.service
        .from('saved_leads').select('lead_id, emails').in('user_id', userIds).contains('emails', [email]).limit(20)
      const match = matchProspectByEmail(prospects ?? [], email)
      if (match) {
        await auth.service.from('live_chat_conversations')
          .update({ prospect_lead_id: match.lead_id }).eq('id', conversationId).eq('workspace_id', workspaceId)
        await recordActivityEvent(auth.service, {
          leadId: match.lead_id, workspaceId, eventType: 'live_chat_linked',
          summary: 'Website chat linked to this prospect by exact email match.',
          actorId: auth.user.id,
          details: { source: 'live_chat', conversation_id: conversationId },
        })
        return NextResponse.json({ ok: true, leadId: match.lead_id, alreadyLinked: false })
      }
    }
    if (!email) {
      return NextResponse.json({ error: 'This visitor chatted anonymously. Ask for an email before converting to a prospect.' }, { status: 400 })
    }
    // Create following the import precedent: leads row first (saved_leads
    // .lead_id references leads.id), then saved_leads for the agent.
    const placeId = `live-chat:${workspaceId}:${email}`
    const company = conversation.visitor_name?.trim() || email.split('@')[1] || 'Website chat visitor'
    const { data: lead, error: leadError } = await auth.service.from('leads').upsert({
      place_id: placeId, company, industry: 'Business', location: null, address: null,
      phone: null, website: null, emails: [email], contact_links: [], rating: null,
      reviews_count: 0, maps_url: null, last_enriched_at: nowIso,
    }, { onConflict: 'place_id' }).select('id').single()
    if (leadError || !lead) return NextResponse.json({ error: 'Prospect could not be created.' }, { status: 500 })
    const { error: savedError } = await auth.service.from('saved_leads').upsert({
      user_id: auth.user.id, lead_id: lead.id, place_id: placeId, company,
      industry: 'Business', location: null, website: null, phone: null,
      emails: [email], contact_links: [], rating: null, reviews_count: 0,
      maps_url: null, status: 'new',
    }, { onConflict: 'user_id,place_id' })
    if (savedError) return NextResponse.json({ error: 'Prospect could not be saved.' }, { status: 500 })
    await auth.service.from('live_chat_conversations')
      .update({ prospect_lead_id: lead.id }).eq('id', conversationId).eq('workspace_id', workspaceId)
    await recordActivityEvent(auth.service, {
      leadId: lead.id, workspaceId, eventType: 'live_chat_converted',
      summary: 'Prospect created from a website chat conversation.',
      actorId: auth.user.id,
      details: { source: 'live_chat', conversation_id: conversationId },
    })
    return NextResponse.json({ ok: true, leadId: lead.id, alreadyLinked: false })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}

/** Settings: enable flag (default off), answerer, hours, reply window. */
export async function PATCH(request: Request) {
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : ''
  const auth = await authorizeWorkspace(workspaceId, { write: true })
  if ('response' in auth) return auth.response
  if (!ADMIN_ROLES.has(auth.role)) {
    return NextResponse.json({ error: 'Only workspace admins can change live chat settings.' }, { status: 403 })
  }
  const { settings: current } = await loadLiveChatSettings(auth.service, workspaceId)
  const next: LiveChatSettings = {
    enabled: typeof body.enabled === 'boolean' ? body.enabled : current.enabled,
    answererName: typeof body.answererName === 'string'
      ? (body.answererName.trim() || null)
      : current.answererName,
    hours: body.hours === null ? null : body.hours !== undefined ? parseLiveChatHours(body.hours) : current.hours,
    replyWithinMinutes: typeof body.replyWithinMinutes === 'number' ? body.replyWithinMinutes : current.replyWithinMinutes,
  }
  if (body.hours !== undefined && body.hours !== null && !next.hours) {
    return NextResponse.json({ error: 'Chat hours need days, a start before the end (HH:MM), and a valid timezone.' }, { status: 400 })
  }
  const invalid = validateLiveChatSettings(next)
  if (invalid) return NextResponse.json({ error: invalid }, { status: 400 })
  const { error } = await auth.service.from('workspaces').update({
    live_chat_enabled: next.enabled,
    live_chat_answerer_name: next.answererName,
    live_chat_hours: next.hours,
    live_chat_reply_within_minutes: next.replyWithinMinutes,
  }).eq('id', workspaceId)
  if (error) {
    const schemaMissing = error.code === '42703' || error.code === 'PGRST204'
    return NextResponse.json({
      error: schemaMissing
        ? 'Live chat settings are not available yet. The Phase 3 migration must be applied first; chat stays disabled until then.'
        : 'Live chat settings could not be saved.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  await recordAuditEvent(auth.service, {
    actorId: auth.user.id, workspaceId, eventType: 'live_chat_settings_updated',
    metadata: { enabled: next.enabled, answererNamed: Boolean(next.answererName) },
  })
  return NextResponse.json({ ok: true, settings: next, availability: chatAvailability(next) })
}
