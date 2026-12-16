import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { whatsappWebhookAuthorized } from '@/lib/whatsapp-server'
import { workspaceIdFromWhatsAppSessionKey } from '@/lib/whatsapp-manual'

/**
 * Worker -> Prospect OS webhook (shared-secret bearer).
 *
 * The worker reports shared-channel status changes and inbound/outbound
 * messages so every workspace member can see chat history in the inbox.
 * Nothing here triggers any automated reply: inbound messages are stored
 * for display only.
 */
export async function POST(request: Request) {
  if (!whatsappWebhookAuthorized(request)) {
    return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  }
  const body = await request.json().catch(() => null)
  const workspaceId = workspaceIdFromWhatsAppSessionKey(body?.sessionKey)
  if (!workspaceId) {
    return NextResponse.json({ error: 'Invalid session key.' }, { status: 400 })
  }
  const service = createServiceClient()

  if (body.type === 'status') {
    const status = typeof body.status === 'string' ? body.status : 'disconnected'
    const phone = typeof body.phone === 'string' ? body.phone : null
    await service.from('whatsapp_connections').upsert(
      { workspace_id: workspaceId, status, phone, updated_at: new Date().toISOString() },
      { onConflict: 'workspace_id' },
    )
    return NextResponse.json({ ok: true })
  }

  if (body.type === 'message') {
    const message = body.message ?? {}
    if (typeof message.id !== 'string' || typeof message.chatJid !== 'string') {
      return NextResponse.json({ error: 'Invalid message.' }, { status: 400 })
    }
    await service.from('whatsapp_messages').upsert(
      {
        workspace_id: workspaceId,
        wa_message_id: message.id,
        chat_jid: message.chatJid,
        from_me: Boolean(message.fromMe),
        body: typeof message.body === 'string' ? message.body.slice(0, 8192) : '',
        sent_at: typeof message.sentAt === 'string' ? message.sentAt : new Date().toISOString(),
      },
      { onConflict: 'workspace_id,wa_message_id' },
    )
    return NextResponse.json({ ok: true })
  }

  return NextResponse.json({ error: 'Unknown event type.' }, { status: 400 })
}
