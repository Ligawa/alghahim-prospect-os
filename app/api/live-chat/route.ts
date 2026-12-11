import { NextResponse } from 'next/server'
import { authorizeWorkspace } from '@/lib/workspace-authorization'
import { recordAuditEvent } from '@/lib/audit'
import { buildChatClosingEmail, buildMissedChatEmail, sendChatEmail } from '@/lib/chat-email'
import { recordActivityEvent } from '@/lib/activity-events'
import { buildTicketEmail, chatTicketAlreadyCreated, ensureTicketNumbers, insertTicketWithNumber, parseTicketNumber } from '@/lib/ticket-number'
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
async function missedEmail(input: { to: string; workspaceName: string | null; conversationId: string }) {
  await sendChatEmail(
    input.to,
    buildMissedChatEmail({ workspaceName: input.workspaceName }),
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
  const baseCols = 'id, workspace_id, visitor_name, visitor_email, status, outcome, prospect_lead_id, started_at, last_message_at, closed_at'
  let convQuery = await auth.service
    .from('live_chat_conversations')
    .select(`${baseCols}, assigned_to, claimed_at, escalated_at, ticket_id, ticket_number, visitor_typing_at`)
    .eq('workspace_id', workspaceId)
    .order('last_message_at', { ascending: false })
    .limit(200)
  if (convQuery.error && (convQuery.error.code === '42703' || convQuery.error.code === 'PGRST204')) {
    convQuery = await auth.service
      .from('live_chat_conversations')
      .select(`${baseCols}, assigned_to, claimed_at, escalated_at, ticket_id, ticket_number`)
      .eq('workspace_id', workspaceId)
      .order('last_message_at', { ascending: false })
      .limit(200) as typeof convQuery
  }
  if (convQuery.error && (convQuery.error.code === '42703' || convQuery.error.code === 'PGRST204')) {
    convQuery = await auth.service
      .from('live_chat_conversations')
      .select(`${baseCols}, assigned_to, claimed_at, escalated_at`)
      .eq('workspace_id', workspaceId)
      .order('last_message_at', { ascending: false })
      .limit(200) as typeof convQuery
  }
  if (convQuery.error && (convQuery.error.code === '42703' || convQuery.error.code === 'PGRST204')) {
    convQuery = await auth.service
      .from('live_chat_conversations')
      .select(baseCols)
      .eq('workspace_id', workspaceId)
      .order('last_message_at', { ascending: false })
      .limit(200) as typeof convQuery
  }
  const { data: conversations, error } = convQuery
  // Team roster for claim / refer / escalate.
  const { data: memberRows } = await auth.service
    .from('workspace_members').select('user_id, role').eq('workspace_id', workspaceId)
  const memberIds = (memberRows ?? []).map((m) => m.user_id)
  const { data: profileRows } = memberIds.length
    ? await auth.service.from('profiles').select('id, full_name').in('id', memberIds)
    : { data: [] as { id: string; full_name: string | null }[] }
  const nameById = new Map((profileRows ?? []).map((row) => [row.id, row.full_name]))
  const team = (memberRows ?? []).map((m) => ({
    userId: m.user_id,
    role: String(m.role ?? ''),
    name: nameById.get(m.user_id) ?? 'Team member',
  }))
  // Ticket issued per conversation (Wilson, 11 Dec 2026): column when
  // migration 202612110008 is applied, else parsed from the system
  // note written at creation. Agent sees the number; button hides.
  const ticketByConversation = new Map<string, string>()
  const { data: ticketNotes } = await auth.service
    .from('live_chat_messages')
    .select('conversation_id, body')
    .eq('workspace_id', workspaceId)
    .eq('sender', 'system')
    .or('body.ilike.%TKT-%,body.ilike.%support ticket has been created%')
    .limit(500)
  const notesByConversation = new Map<string, string[]>()
  for (const note of ticketNotes ?? []) {
    const bodies = notesByConversation.get(note.conversation_id) ?? []
    bodies.push(note.body)
    notesByConversation.set(note.conversation_id, bodies)
    const number = parseTicketNumber(note.body)
    if (number && !ticketByConversation.has(note.conversation_id)) {
      ticketByConversation.set(note.conversation_id, number)
    }
  }
  // Legacy chat tickets (created before numbering): the conversation
  // has a "ticket created" system note but no number and no link, so
  // the Create button wrongly stayed visible. Find the unlinked
  // Chat ticket, backfill its number, link both ways, and the banner
  // replaces the button (Wilson, 11 Dec 2026 re-verify).
  const { data: workspaceTickets } = await auth.service
    .from('crm_tickets')
    .select('id, title, description, ticket_number, conversation_id, created_at')
    .eq('workspace_id', workspaceId)
    .order('created_at', { ascending: true })
    .limit(250)
  const numberedTickets = await ensureTicketNumbers(auth.service as never, (workspaceTickets ?? []).map((ticket: Record<string, unknown>) => ({
    ...ticket, id: ticket.id as string,
    ticket_number: (ticket.ticket_number as string | null) ?? parseTicketNumber(ticket.description as string | null),
  })))
  const unlinkedChatTickets = (numberedTickets as Record<string, unknown>[]).filter((ticket) =>
    !ticket.conversation_id && /^chat:/i.test(String(ticket.title ?? '')))
  for (const conversation of conversations ?? []) {
    const row = conversation as Record<string, unknown>
    if (row.ticket_number || ticketByConversation.has(row.id as string)) continue
    const linked = (numberedTickets as Record<string, unknown>[]).find((ticket) => ticket.conversation_id === row.id)
      ?? (row.ticket_id ? (numberedTickets as Record<string, unknown>[]).find((ticket) => ticket.id === row.ticket_id) : undefined)
    const legacy = linked ?? (chatTicketAlreadyCreated(notesByConversation.get(row.id as string) ?? [])
      ? unlinkedChatTickets.shift()
      : undefined)
    if (!legacy?.ticket_number) continue
    ticketByConversation.set(row.id as string, legacy.ticket_number as string)
    await auth.service.from('crm_tickets')
      .update({ conversation_id: row.id }).eq('id', legacy.id).is('conversation_id', null)
    await auth.service.from('live_chat_conversations')
      .update({ ticket_id: legacy.id, ticket_number: legacy.ticket_number })
      .eq('id', row.id).eq('workspace_id', workspaceId)
  }
  const conversationsWithTickets = (conversations ?? []).map((conversation: Record<string, unknown>) => ({
    ...conversation,
    ticket_number: (conversation.ticket_number as string | null) ?? ticketByConversation.get(conversation.id as string) ?? null,
  }))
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
    conversations: error ? [] : sortInbox(conversationsWithTickets as never),
    team,
    currentUserId: auth.user.id,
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
    // Replying claims an unassigned chat (best effort pre-migration).
    await auth.service.from('live_chat_conversations')
      .update({ assigned_to: auth.user.id, claimed_at: nowIso })
      .eq('id', conversationId).eq('workspace_id', workspaceId).is('assigned_to', null)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'close') {
    const outcome = typeof body.outcome === 'string' ? body.outcome : ''
    if (!(LIVE_CHAT_OUTCOMES as readonly string[]).includes(outcome)) {
      return NextResponse.json({ error: 'Choose a one-line outcome: answered, converted to prospect, or spam.' }, { status: 400 })
    }
    const wasClosed = conversation.status === 'closed'
    await auth.service.from('live_chat_conversations')
      .update({ status: 'closed', outcome, closed_at: nowIso })
      .eq('id', conversationId).eq('workspace_id', workspaceId)
    // Answered chat ends with a proper thank-you — never "sorry we
    // missed you" (Wilson, 11 Dec 2026). Spam gets no email; the
    // idempotency key + wasClosed guard stop repeats.
    if (!wasClosed && outcome !== 'spam' && conversation.visitor_email?.trim()) {
      try {
        const { data: workspace } = await auth.service.from('workspaces')
          .select('name, company_name').eq('id', workspaceId).maybeSingle()
        const { data: linked } = await auth.service.from('live_chat_conversations')
          .select('ticket_number').eq('id', conversationId).maybeSingle()
        await sendChatEmail(
          conversation.visitor_email.trim(),
          buildChatClosingEmail({
            workspaceName: workspace?.company_name ?? workspace?.name ?? null,
            visitorName: conversation.visitor_name,
            ticketNumber: (linked?.ticket_number as string | null) ?? null,
          }),
          `live-chat-closed-${conversationId}`,
        )
      } catch (reason) {
        console.error('[live-chat] closing email failed', reason)
      }
    }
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


  // Chat lifecycle: claim, refer/transfer, escalate, create ticket.
  // Assignment columns need migration 202612110007; pre-migration the
  // update errors and we say so plainly instead of pretending.
  const lifecycleError = (error: { code?: string } | null) => NextResponse.json(
    { error: error && (error.code === '42703' || error.code === 'PGRST204')
      ? 'Chat assignment is not switched on yet (migration pending). You can still reply and close chats.'
      : 'That chat action could not be saved.' },
    { status: 503 },
  )
  const memberName = async (userId: string) => {
    const { data } = await auth.service.from('profiles').select('full_name').eq('id', userId).maybeSingle()
    return data?.full_name ?? 'A team member'
  }
  const systemNote = async (text: string) => {
    await auth.service.from('live_chat_messages').insert({
      conversation_id: conversationId, workspace_id: workspaceId, sender: 'system', body: text,
    })
  }
  const assign = async (userId: string, extra: Record<string, unknown> = {}) => auth.service
    .from('live_chat_conversations')
    .update({ assigned_to: userId, claimed_at: nowIso, status: 'open', ...extra })
    .eq('id', conversationId).eq('workspace_id', workspaceId)

  if (body.action === 'typing') {
    // Agent typing heartbeat for the visitor widget; best-effort until
    // migration 202612110008 adds agent_typing_at.
    await auth.service.from('live_chat_conversations')
      .update({ agent_typing_at: new Date().toISOString() })
      .eq('id', conversationId).eq('workspace_id', workspaceId)
    return NextResponse.json({ ok: true })
  }

  if (body.action === 'claim') {
    if (conversation.status === 'closed') return NextResponse.json({ error: 'This conversation is closed.' }, { status: 409 })
    const { error } = await assign(auth.user.id)
    if (error) return lifecycleError(error)
    await systemNote(`${await memberName(auth.user.id)} joined the chat.`)
    return NextResponse.json({ ok: true, assignedTo: auth.user.id })
  }

  if (body.action === 'transfer') {
    const toUserId = typeof body.toUserId === 'string' ? body.toUserId : ''
    const { data: target } = await auth.service.from('workspace_members')
      .select('user_id').eq('workspace_id', workspaceId).eq('user_id', toUserId).maybeSingle()
    if (!target) return NextResponse.json({ error: 'Choose a team member in this workspace.' }, { status: 400 })
    const { error } = await assign(toUserId)
    if (error) return lifecycleError(error)
    await systemNote(`You have been referred to ${await memberName(toUserId)}, who will continue this chat.`)
    return NextResponse.json({ ok: true, assignedTo: toUserId })
  }

  if (body.action === 'escalate') {
    const { data: members } = await auth.service.from('workspace_members')
      .select('user_id, role').eq('workspace_id', workspaceId)
    const rank = (role: string) => role === 'workspace_admin' ? 3 : /admin|manager/i.test(role) ? 2 : 1
    const senior = [...(members ?? [])]
      .filter((m) => m.user_id !== auth.user.id)
      .sort((a, b) => rank(String(b.role)) - rank(String(a.role)))[0]
    if (!senior) return NextResponse.json({ error: 'No senior team member to escalate to.' }, { status: 400 })
    const { error } = await assign(senior.user_id, { escalated_at: nowIso })
    if (error) return lifecycleError(error)
    await systemNote(`This chat has been escalated to ${await memberName(senior.user_id)}.`)
    return NextResponse.json({ ok: true, assignedTo: senior.user_id })
  }

  if (body.action === 'create_ticket') {
    // One ticket per conversation (Wilson, 11 Dec 2026): if a ticket
    // was already issued, return its number — never a duplicate, and
    // the agent button disappears once the number exists.
    const { data: existingNotes } = await auth.service.from('live_chat_messages')
      .select('body').eq('conversation_id', conversationId)
      .eq('workspace_id', workspaceId).eq('sender', 'system')
      .ilike('body', '%TKT-%').limit(5)
    const existingNumber = (existingNotes ?? [])
      .map((note) => parseTicketNumber(note.body)).find(Boolean) ?? null
    if (existingNumber) {
      return NextResponse.json({ ok: true, ticketNumber: existingNumber, alreadyIssued: true })
    }
    // Legacy ticket without a number: backfill + link + email instead
    // of creating a duplicate.
    const { data: allNotes } = await auth.service.from('live_chat_messages')
      .select('body').eq('conversation_id', conversationId)
      .eq('workspace_id', workspaceId).eq('sender', 'system').limit(50)
    if (chatTicketAlreadyCreated((allNotes ?? []).map((note) => note.body))) {
      const { data: legacyRows } = await auth.service.from('crm_tickets')
        .select('id, title, description, ticket_number, conversation_id')
        .eq('workspace_id', workspaceId)
        .or(`conversation_id.eq.${conversationId},title.ilike.Chat:%`)
        .order('created_at', { ascending: true }).limit(50)
      const legacy = (legacyRows ?? []).find((row: Record<string, unknown>) =>
        row.conversation_id === conversationId || !row.conversation_id)
      if (legacy) {
        const [numbered] = await ensureTicketNumbers(auth.service, [{
          ...legacy, id: legacy.id as string,
          ticket_number: (legacy.ticket_number as string | null) ?? parseTicketNumber(legacy.description as string | null),
        }])
        const ticketNumber = numbered.ticket_number as string
        await auth.service.from('crm_tickets')
          .update({ conversation_id: conversationId }).eq('id', legacy.id)
        await auth.service.from('live_chat_conversations')
          .update({ ticket_id: legacy.id, ticket_number: ticketNumber })
          .eq('id', conversationId).eq('workspace_id', workspaceId)
        const visitorEmail = conversation.visitor_email?.trim() || null
        await systemNote(`Ticket ${ticketNumber} has been issued for this chat.${visitorEmail ? ` A confirmation has been emailed to ${visitorEmail} —` : ''} please quote ${ticketNumber} in any follow-up.`)
        let emailSent = false
        if (visitorEmail) {
          const { data: workspace } = await auth.service.from('workspaces')
            .select('name, company_name').eq('id', workspaceId).maybeSingle()
          const email = buildTicketEmail({
            ticketNumber,
            workspaceName: workspace?.company_name ?? workspace?.name ?? null,
            requesterName: conversation.visitor_name,
            title: String(legacy.title ?? 'Support ticket'),
            source: 'chat',
          })
          const sent = await sendChatEmail(visitorEmail, email, `ticket-number-${ticketNumber}`)
          emailSent = sent.ok
        }
        return NextResponse.json({ ok: true, ticketId: legacy.id, ticketNumber, emailSent, alreadyIssued: true })
      }
    }
    const { data: transcript } = await auth.service.from('live_chat_messages')
      .select('sender, body, created_at').eq('conversation_id', conversationId)
      .eq('workspace_id', workspaceId).order('created_at', { ascending: true }).limit(100)
    const firstVisitor = (transcript ?? []).find((m) => m.sender === 'visitor')?.body ?? 'Website chat'
    const title = (typeof body.title === 'string' && body.title.trim()
      ? body.title.trim() : `Chat: ${firstVisitor}`).slice(0, 200)
    const description = (transcript ?? [])
      .map((m) => `${m.sender}: ${m.body}`).join('\n').slice(0, 5000)
    const { ticket, ticketNumber, error } = await insertTicketWithNumber(auth.service, {
      workspace_id: workspaceId,
      company_id: null,
      title,
      description,
      status: 'open',
      priority: 'normal',
      owner_id: auth.user.id,
      created_by: auth.user.id,
      requester_name: conversation.visitor_name ?? 'Website chat visitor',
      requester_email: conversation.visitor_email,
      category: 'General',
      source: 'internal',
      consent_at: nowIso,
      conversation_id: conversationId,
    })
    if (error || !ticket) return lifecycleError(error)
    // Link conversation -> ticket when the columns exist (best effort).
    await auth.service.from('live_chat_conversations')
      .update({ ticket_id: ticket.id, ticket_number: ticketNumber })
      .eq('id', conversationId).eq('workspace_id', workspaceId)
    const visitorEmail = conversation.visitor_email?.trim() || null
    await systemNote(visitorEmail
      ? `Ticket ${ticketNumber} has been issued for this chat. A confirmation has been emailed to ${visitorEmail} — please quote ${ticketNumber} in any follow-up.`
      : `Ticket ${ticketNumber} has been issued for this chat. Please share your email address here so we can email your ticket confirmation — quote ${ticketNumber} in any follow-up.`)
    let emailSent = false
    if (visitorEmail) {
      const { data: workspace } = await auth.service.from('workspaces')
        .select('name, company_name').eq('id', workspaceId).maybeSingle()
      const email = buildTicketEmail({
        ticketNumber,
        workspaceName: workspace?.company_name ?? workspace?.name ?? null,
        requesterName: conversation.visitor_name,
        title,
        source: 'chat',
      })
      const sent = await sendChatEmail(visitorEmail, email, `ticket-number-${ticketNumber}`)
      emailSent = sent.ok
      if (!sent.ok) console.error('[live-chat] ticket email failed', sent.error)
    }
    return NextResponse.json({ ok: true, ticketId: ticket.id, ticketNumber, emailSent }, { status: 201 })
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
