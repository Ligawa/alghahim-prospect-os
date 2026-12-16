'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { AlertTriangle, Loader2, MessageCircle, QrCode, Send, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { WhatsAppChat, WhatsAppMessage, WhatsAppSessionStatus } from '@/lib/whatsapp-manual'

type StatusResponse = {
  status: WhatsAppSessionStatus
  phone?: string | null
  qrDataUrl?: string | null
  chats?: WhatsAppChat[]
  canManage?: boolean
  warning?: string
  error?: string
}

/**
 * Workspace-shared manual WhatsApp channel. A manager/admin connects the
 * workspace number (QR, like WhatsApp Web); every member can read the
 * shared inbox and reply manually one message at a time. Sends are audited
 * per member. No automation, bulk, templates or scheduling — by design.
 */
export function WhatsAppInbox({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<StatusResponse | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [activeChat, setActiveChat] = useState<WhatsAppChat | null>(null)
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [draft, setDraft] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const refresh = useCallback(async () => {
    const res = await fetch(`/api/integrations/whatsapp?workspaceId=${encodeURIComponent(workspaceId)}`)
    const body = (await res.json().catch(() => ({}))) as StatusResponse
    if (res.ok) setData(body)
    else setError(body.error ?? 'Could not load WhatsApp status.')
  }, [workspaceId])

  useEffect(() => {
    refresh()
    // Poll while pairing/connecting so the QR and status stay fresh.
    pollRef.current = setInterval(refresh, 4000)
    return () => { if (pollRef.current) clearInterval(pollRef.current) }
  }, [refresh])

  useEffect(() => {
    if (!activeChat) { setMessages([]); return }
    fetch(`/api/integrations/whatsapp?workspaceId=${encodeURIComponent(workspaceId)}&chatJid=${encodeURIComponent(activeChat.jid)}`)
      .then((r) => r.json())
      .then((body) => setMessages(body.messages ?? []))
      .catch(() => setMessages([]))
  }, [activeChat, workspaceId])

  async function post(payload: Record<string, unknown>) {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/integrations/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ...payload }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'Request failed.')
      await refresh()
      return body
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed.')
      return null
    } finally { setBusy(false) }
  }

  async function sendManual() {
    const phone = activeChat?.phone ?? newPhone
    if (!phone || !draft.trim()) return
    const result = await post({ action: 'send', phone, body: draft, humanInitiated: true })
    if (result) {
      setDraft('')
      if (activeChat) {
        setMessages((prev) => [...prev, {
          id: `local-${Date.now()}`, chatJid: activeChat.jid, fromMe: true,
          body: draft, sentAt: new Date().toISOString(),
        }])
      }
    }
  }

  const status = data?.status ?? 'disconnected'

  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <div className="flex items-start gap-4">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground">
          <MessageCircle className="size-5" />
        </span>
        <div>
          <h2 className="text-xl font-semibold">Workspace WhatsApp channel (manual)</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-muted-foreground">
            One WhatsApp number for the whole workspace: a manager connects it, then every
            member can read chats and message manually from here. One-to-one only —
            no automation, bulk sending, templates or scheduling. Sends are recorded
            against the member who sent them.
          </p>
        </div>
      </div>

      {data?.warning && (
        <div className="mt-5 flex gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm leading-6">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-600" />
          <p>{data.warning}</p>
        </div>
      )}
      {error && <div className="mt-4 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{error}</div>}

      {status === 'not_configured' && (
        <p className="mt-5 text-sm text-muted-foreground">
          The WhatsApp inbox service is not set up yet. Once the worker is deployed and configured,
          a workspace manager will be able to connect the workspace number here.
        </p>
      )}

      {(status === 'disconnected' || status === 'logged_out') && !data?.canManage && (
        <p className="mt-5 text-sm text-muted-foreground">
          No WhatsApp number is connected to this workspace yet. Ask a workspace
          manager or admin to connect the workspace number — once connected, you
          will be able to read chats and send manual messages here.
        </p>
      )}

      {(status === 'disconnected' || status === 'logged_out') && data?.canManage && (
        <div className="mt-5 grid gap-4">
          <label className="flex items-start gap-3 text-sm leading-6">
            <input type="checkbox" className="mt-1" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
            <span>I understand this links the workspace number as a linked device, every workspace member will be able to read these chats and send manual messages from it, it is not an official WhatsApp integration, and WhatsApp may restrict or ban the number.</span>
          </label>
          <div>
            <Button disabled={!acknowledged || busy} onClick={() => post({ action: 'connect', acknowledgedWarning: true })}>
              {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <QrCode className="mr-2 size-4" />}
              Connect workspace WhatsApp
            </Button>
          </div>
        </div>
      )}

      {(status === 'awaiting_qr' || status === 'connecting') && (
        <div className="mt-5 grid justify-items-start gap-3">
          <p className="text-sm text-muted-foreground">
{data?.canManage
              ? 'On the workspace phone open WhatsApp → Settings → Linked devices → Link a device, then scan:'
              : 'A workspace manager is connecting the workspace number…'}
          </p>
          {data?.qrDataUrl
            // eslint-disable-next-line @next/next/no-img-element
            ? <img src={data.qrDataUrl} alt="WhatsApp pairing QR code" className="size-56 rounded-xl border border-border bg-white p-2" />
            : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" /> Preparing QR code…</p>}
        </div>
      )}

      {status === 'connected' && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[280px_1fr]">
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <p className="text-sm font-medium">Connected{data?.phone ? ` · +${data.phone}` : ''}</p>
              {data?.canManage && (
                <Button variant="outline" size="sm" disabled={busy} onClick={() => post({ action: 'disconnect' })}>
                  <Unplug className="mr-1 size-3.5" /> Disconnect
                </Button>
              )}
            </div>
            <ul className="grid max-h-[420px] gap-1 overflow-y-auto">
              {(data?.chats ?? []).map((chat) => (
                <li key={chat.jid}>
                  <button
                    type="button"
                    onClick={() => setActiveChat(chat)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-muted ${activeChat?.jid === chat.jid ? 'bg-muted font-medium' : ''}`}
                  >
                    {chat.name ?? (chat.phone ? `+${chat.phone}` : chat.jid)}
                    {chat.unreadCount > 0 && <span className="ml-2 rounded-full bg-primary px-1.5 text-xs text-primary-foreground">{chat.unreadCount}</span>}
                  </button>
                </li>
              ))}
              {(data?.chats ?? []).length === 0 && (
                <li className="px-3 py-2 text-sm text-muted-foreground">No chats yet. Start one below.</li>
              )}
            </ul>
          </div>

          <div className="grid gap-3">
            <div className="max-h-[420px] min-h-40 overflow-y-auto rounded-xl border border-border p-4">
              {activeChat ? (
                <div className="grid gap-2">
                  {messages.map((message) => (
                    <div key={message.id} className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm leading-6 ${message.fromMe ? 'justify-self-end bg-primary text-primary-foreground' : 'justify-self-start bg-muted'}`}>
                      {message.body}
                    </div>
                  ))}
                  {messages.length === 0 && <p className="text-sm text-muted-foreground">No messages in this chat yet.</p>}
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Choose a chat, or enter a number below to start a new one.</p>
              )}
            </div>
            {!activeChat && (
              <input
                className="h-10 rounded-lg border border-input bg-background px-3 text-sm"
                placeholder="Phone with country code, e.g. 2547…"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
              />
            )}
            <div className="flex gap-2">
              <textarea
                className="min-h-10 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm"
                placeholder="Type your message…"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={2}
              />
              <Button disabled={busy || !draft.trim() || (!activeChat && !newPhone.trim())} onClick={sendManual}>
                {busy ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Send className="mr-2 size-4" />}
                Send
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Messages are sent from the workspace number, one at a time, exactly as you type them, and recorded against you.
            </p>
          </div>
        </div>
      )}
    </section>
  )
}
