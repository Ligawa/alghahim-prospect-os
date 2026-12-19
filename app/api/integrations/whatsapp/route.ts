import { NextResponse } from 'next/server'
import { authorizeWorkspaceMember, type ServiceClient } from '@/lib/integration-server'
import { recordAuditEvent } from '@/lib/audit'
import {
  WHATSAPP_MANUAL_WARNING, canManageWhatsAppChannel, isWhatsAppCheckFresh,
  manualSendRateError, normalizeWhatsAppPhone, validateManualSend,
  validateWhatsAppCheck, whatsappChannelSessionKey, whatsappCheckRateError,
  whatsappPresenceFromExists, type WhatsAppVerification,
} from '@/lib/whatsapp-manual'
import { whatsappWorker, whatsappWorkerConfigured } from '@/lib/whatsapp-server'

/**
 * Workspace-shared manual WhatsApp channel (linked device).
 *
 * Wilson, 16 Dec 2026: a manager/admin connects ONE WhatsApp number to the
 * workspace; every member can then read the shared inbox and send manual
 * one-to-one messages through it (including starting a conversation from a
 * CRM prospect record). Only managers may connect/disconnect or see the
 * pairing QR. Every send is audited against the member who sent it.
 * Manual only — see lib/whatsapp-manual.ts. No bulk/automation endpoints.
 */

const MANAGER_ONLY = 'Only a workspace manager or admin can connect or disconnect the WhatsApp channel.'

type CheckRow = { on_whatsapp: boolean; checked_at: string }

function verificationFromRow(row: CheckRow | null | undefined): WhatsAppVerification {
  if (!row) return { presence: 'unknown', checkedAt: null, fresh: false }
  return {
    presence: whatsappPresenceFromExists(row.on_whatsapp),
    checkedAt: row.checked_at,
    fresh: isWhatsAppCheckFresh(new Date(row.checked_at).getTime(), Date.now()),
  }
}

/**
 * Latest cached presence check for one number. Reading the cache never
 * probes WhatsApp — only the manual POST 'check' action does. Returns
 * null when the checks table is not migrated yet.
 */
async function cachedVerification(
  service: ServiceClient,
  workspaceId: string,
  phone: string,
): Promise<WhatsAppVerification | null> {
  const { data, error } = await service
    .from('whatsapp_verification_checks')
    .select('on_whatsapp, checked_at')
    .eq('workspace_id', workspaceId)
    .eq('recipient_phone', phone)
    .order('checked_at', { ascending: false })
    .limit(1)
  if (error) return null
  return verificationFromRow((data ?? [])[0])
}

/** GET ?workspaceId= — shared channel status (+ QR for managers, chats/messages). */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const workspaceId = url.searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  const canManage = canManageWhatsAppChannel(auth.role)
  const meta = { shared: true, canManage, role: auth.role, warning: WHATSAPP_MANUAL_WARNING }
  if (!whatsappWorkerConfigured()) {
    return NextResponse.json({ status: 'not_configured', ...meta })
  }
  const key = whatsappChannelSessionKey(workspaceId!)
  const chatJid = url.searchParams.get('chatJid')
  const path = chatJid
    ? `/sessions/${encodeURIComponent(key)}/messages?chatJid=${encodeURIComponent(chatJid)}`
    : `/sessions/${encodeURIComponent(key)}`
  const res = await whatsappWorker(path)
  if (!res.ok || !res.data) {
    return NextResponse.json({ error: 'WhatsApp service is unavailable right now.' }, { status: 502 })
  }
  const data = { ...(res.data as Record<string, unknown>) }
  // The pairing QR is a credential: only managers connecting the channel see it.
  if (!canManage) delete data.qrDataUrl
  return NextResponse.json({ ...data, ...meta })
}

/**
 * POST { workspaceId, action, ... }
 *   action: 'connect'    { acknowledgedWarning: true } — managers only, QR pairing
 *   action: 'disconnect' — managers only, log out + wipe session + DB messages
 *   action: 'read'       { chatJid } — any member, mark chat read (unread=0)
 *   action: 'send'       { phone, body, humanInitiated: true } — any member,
 *                        ONE manual message through the shared number, audited
 *   action: 'verification' { phone } — cached badge read; never probes
 *   action: 'check'      { phone, humanInitiated: true } — any member,
 *                        ONE manual "is this number on WhatsApp?" check,
 *                        paced/capped, cached 24h, audited. No bulk checks.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  // Cached badge read: no worker, no probe, phone stays out of URL logs.
  if (body.action === 'verification') {
    const phone = normalizeWhatsAppPhone(body.phone)
    if (!phone) return NextResponse.json({ error: 'Enter a valid phone number with country code.' }, { status: 400 })
    const verification = await cachedVerification(auth.service, workspaceId!, phone)
    return NextResponse.json({ ok: true, verification })
  }
  if (!whatsappWorkerConfigured()) {
    return NextResponse.json({ error: 'WhatsApp inbox is not set up yet.' }, { status: 503 })
  }
  const key = whatsappChannelSessionKey(workspaceId!)
  const canManage = canManageWhatsAppChannel(auth.role)

  if (body.action === 'connect') {
    if (!canManage) return NextResponse.json({ error: MANAGER_ONLY }, { status: 403 })
    if (body.acknowledgedWarning !== true) {
      return NextResponse.json({ error: 'Please read and accept the connection warning first.', warning: WHATSAPP_MANUAL_WARNING }, { status: 400 })
    }
    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/connect`, {})
    if (!res.ok) return NextResponse.json({ error: 'Could not start WhatsApp pairing.' }, { status: 502 })
    await recordAuditEvent(auth.service, {
      workspaceId: workspaceId!, actorId: auth.user.id,
      eventType: 'whatsapp_channel_connect_started', metadata: { role: auth.role },
    })
    return NextResponse.json(res.data ?? { status: 'awaiting_qr' })
  }

  if (body.action === 'disconnect') {
    if (!canManage) return NextResponse.json({ error: MANAGER_ONLY }, { status: 403 })
    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/disconnect`, {})
    if (!res.ok) return NextResponse.json({ error: 'Could not disconnect WhatsApp.' }, { status: 502 })
    // Wipe stored messages too: disconnect previously left every
    // whatsapp_messages row behind for the next connection to inherit.
    const { error: wipeError } = await auth.service
      .from('whatsapp_messages').delete().eq('workspace_id', workspaceId!)
    if (wipeError) return NextResponse.json({ error: 'WhatsApp disconnected, but stored messages could not be wiped.' }, { status: 502 })
    await auth.service.from('whatsapp_connections').upsert(
      { workspace_id: workspaceId!, status: 'disconnected', phone: null, updated_at: new Date().toISOString() },
      { onConflict: 'workspace_id' },
    )
    await recordAuditEvent(auth.service, {
      workspaceId: workspaceId!, actorId: auth.user.id,
      eventType: 'whatsapp_channel_disconnected', metadata: { role: auth.role },
    })
    return NextResponse.json({ ok: true, status: 'disconnected' })
  }

  if (body.action === 'read') {
    const chatJid = typeof body.chatJid === 'string' ? body.chatJid : ''
    if (!/^\d+@(s\.whatsapp\.net|lid)$/.test(chatJid)) {
      return NextResponse.json({ error: 'Invalid chat.' }, { status: 400 })
    }
    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/read`, { chatJid })
    if (!res.ok) return NextResponse.json({ error: 'Could not mark chat as read.' }, { status: 502 })
    return NextResponse.json({ ok: true, chatJid, unreadCount: 0 })
  }

  if (body.action === 'send') {
    const validation = validateManualSend(body)
    if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })

    // Manual pacing caps apply to the shared number as a whole, whoever sends.
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { data: recent } = await auth.service
      .from('whatsapp_manual_sends')
      .select('created_at')
      .eq('workspace_id', workspaceId!)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(200)
    const rateError = manualSendRateError(
      (recent ?? []).map((row: { created_at: string }) => new Date(row.created_at).getTime()),
      Date.now(),
    )
    if (rateError) return NextResponse.json({ error: rateError }, { status: 429 })

    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/send`, {
      phone: validation.phone,
      chatJid: validation.chatJid,
      body: validation.body,
    })
    if (!res.ok) {
      // Worker 422 = number not on WhatsApp: surface that exact reason.
      if (res.status === 422) {
        return NextResponse.json(
          { error: 'This number is not on WhatsApp.' },
          { status: 422 },
        )
      }
      return NextResponse.json(
        { error: 'Message could not be sent. Check the WhatsApp connection and try again.' },
        { status: 502 },
      )
    }
    // Audit: who sent, to whom (last 4 only in the audit trail), via the channel.
    await auth.service.from('whatsapp_manual_sends').insert({
      workspace_id: workspaceId!,
      user_id: auth.user.id,
      recipient_phone: validation.phone,
    })
    await recordAuditEvent(auth.service, {
      workspaceId: workspaceId!, actorId: auth.user.id,
      eventType: 'whatsapp_channel_message_sent',
      metadata: { role: auth.role, recipientLast4: validation.phone.slice(-4) },
    })
    return NextResponse.json({ ok: true, ...(res.data ?? {}) })
  }

  if (body.action === 'check') {
    const validation = validateWhatsAppCheck(body)
    if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })

    // The checks table is the pacing/cache/audit record. Without it we
    // cannot rate-limit presence probing, so fail honestly instead.
    const cached = await cachedVerification(auth.service, workspaceId!, validation.phone)
    if (cached === null) {
      return NextResponse.json(
        { error: 'WhatsApp verification is not set up yet.' },
        { status: 503 },
      )
    }
    // Fresh cached result: show the badge, do not probe WhatsApp again.
    if (cached.fresh) {
      return NextResponse.json({ ok: true, cached: true, verification: cached })
    }

    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { data: recent, error: recentError } = await auth.service
      .from('whatsapp_verification_checks')
      .select('checked_at')
      .eq('workspace_id', workspaceId!)
      .gte('checked_at', since)
      .order('checked_at', { ascending: false })
      .limit(200)
    if (recentError) {
      return NextResponse.json({ error: 'WhatsApp verification is not set up yet.' }, { status: 503 })
    }
    const rateError = whatsappCheckRateError(
      (recent ?? []).map((row: { checked_at: string }) => new Date(row.checked_at).getTime()),
      Date.now(),
    )
    if (rateError) return NextResponse.json({ error: rateError }, { status: 429 })

    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/check`, {
      phone: validation.phone,
    })
    if (!res.ok || !res.data) {
      return NextResponse.json(
        {
          error: res.status === 409
            ? 'Connect the workspace WhatsApp number first, then check.'
            : res.status === 429
              ? 'Too many WhatsApp checks. Try again later.'
              : 'WhatsApp check could not be completed. Try again.',
        },
        { status: res.status === 429 ? 429 : 502 },
      )
    }
    const presence = whatsappPresenceFromExists(
      (res.data as Record<string, unknown>).exists,
    )
    if (presence === 'unknown') {
      return NextResponse.json({ error: 'WhatsApp check did not return a result.' }, { status: 502 })
    }
    const checkedAt = new Date().toISOString()
    await auth.service.from('whatsapp_verification_checks').insert({
      workspace_id: workspaceId!,
      user_id: auth.user.id,
      recipient_phone: validation.phone,
      on_whatsapp: presence === 'on_whatsapp',
      checked_at: checkedAt,
    })
    await recordAuditEvent(auth.service, {
      workspaceId: workspaceId!, actorId: auth.user.id,
      eventType: 'whatsapp_presence_checked',
      metadata: { role: auth.role, recipientLast4: validation.phone.slice(-4), presence },
    })
    return NextResponse.json({
      ok: true,
      cached: false,
      verification: { presence, checkedAt, fresh: true } satisfies WhatsAppVerification,
    })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
