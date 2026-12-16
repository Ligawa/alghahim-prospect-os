import { NextResponse } from 'next/server'
import { authorizeWorkspaceMember } from '@/lib/integration-server'
import { recordAuditEvent } from '@/lib/audit'
import {
  WHATSAPP_MANUAL_WARNING, manualSendRateError, validateManualSend,
} from '@/lib/whatsapp-manual'
import { whatsappWorker, whatsappWorkerConfigured } from '@/lib/whatsapp-server'

/**
 * Manual WhatsApp inbox (linked device).
 *
 * Per-user: each member connects their OWN WhatsApp number. The session key
 * is `${workspaceId}:${userId}` so members never see each other's chats.
 * Manual only — see lib/whatsapp-manual.ts. No bulk/automation endpoints
 * exist here by design.
 */

function sessionKey(workspaceId: string, userId: string) {
  return `${workspaceId}:${userId}`
}

/** GET ?workspaceId= — connection status (+ QR while awaiting scan, chats/messages when connected). */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const workspaceId = url.searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!whatsappWorkerConfigured()) {
    return NextResponse.json({ status: 'not_configured', warning: WHATSAPP_MANUAL_WARNING })
  }
  const key = sessionKey(workspaceId!, auth.user.id)
  const chatJid = url.searchParams.get('chatJid')
  const path = chatJid
    ? `/sessions/${encodeURIComponent(key)}/messages?chatJid=${encodeURIComponent(chatJid)}`
    : `/sessions/${encodeURIComponent(key)}`
  const res = await whatsappWorker(path)
  if (!res.ok || !res.data) {
    return NextResponse.json({ error: 'WhatsApp service is unavailable right now.' }, { status: 502 })
  }
  return NextResponse.json({ ...res.data, warning: WHATSAPP_MANUAL_WARNING })
}

/**
 * POST { workspaceId, action, ... }
 *   action: 'connect'    { acknowledgedWarning: true } — start QR pairing
 *   action: 'disconnect' — log the linked device out and wipe its session
 *   action: 'send'       { phone, body, humanInitiated: true } — ONE manual message
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!whatsappWorkerConfigured()) {
    return NextResponse.json({ error: 'WhatsApp inbox is not set up yet.' }, { status: 503 })
  }
  const key = sessionKey(workspaceId!, auth.user.id)

  if (body.action === 'connect') {
    if (body.acknowledgedWarning !== true) {
      return NextResponse.json({ error: 'Please read and accept the connection warning first.', warning: WHATSAPP_MANUAL_WARNING }, { status: 400 })
    }
    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/connect`, {})
    if (!res.ok) return NextResponse.json({ error: 'Could not start WhatsApp pairing.' }, { status: 502 })
    await recordAuditEvent(auth.service, {
      workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'whatsapp_connect_started',
    })
    return NextResponse.json(res.data ?? { status: 'awaiting_qr' })
  }

  if (body.action === 'disconnect') {
    const res = await whatsappWorker(`/sessions/${encodeURIComponent(key)}/disconnect`, {})
    if (!res.ok) return NextResponse.json({ error: 'Could not disconnect WhatsApp.' }, { status: 502 })
    await recordAuditEvent(auth.service, {
      workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'whatsapp_disconnected',
    })
    return NextResponse.json({ ok: true, status: 'disconnected' })
  }

  if (body.action === 'send') {
    const validation = validateManualSend(body)
    if (!validation.ok) return NextResponse.json({ error: validation.error }, { status: 400 })

    // Manual pacing caps, checked against this user's recent manual sends.
    const since = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    const { data: recent } = await auth.service
      .from('whatsapp_manual_sends')
      .select('created_at')
      .eq('workspace_id', workspaceId!)
      .eq('user_id', auth.user.id)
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
      body: validation.body,
    })
    if (!res.ok) {
      return NextResponse.json(
        { error: 'Message could not be sent. Check the WhatsApp connection and try again.' },
        { status: 502 },
      )
    }
    await auth.service.from('whatsapp_manual_sends').insert({
      workspace_id: workspaceId!,
      user_id: auth.user.id,
      recipient_phone: validation.phone,
    })
    return NextResponse.json({ ok: true, ...(res.data ?? {}) })
  }

  return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
}
