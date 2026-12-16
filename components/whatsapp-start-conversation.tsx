'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Loader2, MessageCircle, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * "Start WhatsApp conversation" from a CRM prospect record.
 *
 * Sends ONE manually typed message from the workspace's shared WhatsApp
 * channel (connected by a manager, see /whatsapp). Any member may send;
 * the send is audited against them. If the channel is not connected, it
 * directs them to a manager — never to automation. The draft is editable;
 * nothing is sent until the person presses Send.
 */
export function WhatsAppStartConversation({
  workspaceId, phone, businessName, leadId, currentStage, nextAction, nextActionAt,
}: {
  workspaceId: string
  phone: string
  businessName?: string | null
  leadId?: string | null
  currentStage?: string | null
  nextAction?: string | null
  nextActionAt?: string | null
}) {
  const [open, setOpen] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [draft, setDraft] = useState(
    businessName ? `Hello ${businessName}, ` : 'Hello, ',
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [sent, setSent] = useState(false)
  const [crmSynced, setCrmSynced] = useState(false)

  async function toggle() {
    const next = !open
    setOpen(next)
    if (next && status === null) {
      const res = await fetch(`/api/integrations/whatsapp?workspaceId=${encodeURIComponent(workspaceId)}`)
      const body = await res.json().catch(() => ({}))
      setStatus(body.status ?? 'disconnected')
    }
  }

  async function send() {
    setBusy(true); setError('')
    try {
      const res = await fetch('/api/integrations/whatsapp', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId, action: 'send', phone, body: draft, humanInitiated: true,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.error ?? 'Message could not be sent.')
      setSent(true)
      // Record on the CRM timeline (channel only, not the message body).
      if (leadId) {
        fetch('/api/activities', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            leadId, workspaceId, eventType: 'whatsapp_message_sent',
            details: { summary: 'WhatsApp conversation started manually from the CRM record.', channel: 'whatsapp' },
          }),
        }).catch(() => {})
        // Sync status back to the CRM: a first manual WhatsApp message moves
        // New -> Contacted. Later stages are never downgraded.
        if (!currentStage || currentStage === 'new') {
          const pipeline = await fetch('/api/pipeline', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              workspaceId, leadId, stage: 'contacted',
              nextAction: nextAction ?? null, nextActionAt: nextActionAt ?? null,
              source: 'whatsapp_manual',
            }),
          }).catch(() => null)
          if (pipeline?.ok) {
            setCrmSynced(true)
            window.dispatchEvent(new Event('crm-dashboard-refresh'))
          }
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Message could not be sent.')
    } finally { setBusy(false) }
  }

  return (
    <span className="inline-flex flex-col items-start gap-2">
      <button
        type="button"
        onClick={toggle}
        className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-xs font-medium ring-1 ring-white/20 hover:bg-white/25"
      >
        <MessageCircle className="size-3.5" />WhatsApp · {phone}
      </button>
      {open && (
        <span className="w-80 max-w-[85vw] rounded-2xl bg-card p-4 text-left text-foreground shadow-lg ring-1 ring-border">
          {sent ? (
            <span className="grid gap-2 text-sm">
              <span>Message sent from the workspace WhatsApp number.{crmSynced ? ' CRM stage updated to Contacted.' : ''}</span>
              <Link href="/whatsapp" className="font-medium text-primary hover:underline">
                Open WhatsApp inbox to continue the conversation
              </Link>
            </span>
          ) : status === null ? (
            <span className="flex items-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" /> Checking the workspace WhatsApp channel…
            </span>
          ) : status !== 'connected' ? (
            <span className="grid gap-2 text-sm leading-6">
              <span>
                {status === 'not_configured'
                  ? 'The WhatsApp inbox service is not set up yet.'
                  : 'No WhatsApp number is connected to this workspace yet. Ask a workspace manager or admin to connect it, then you can start conversations from here.'}
              </span>
              {status !== 'not_configured' && (
                <Link href="/whatsapp" className="font-medium text-primary hover:underline">
                  Open WhatsApp channel
                </Link>
              )}
            </span>
          ) : (
            <span className="grid gap-2">
              <span className="text-sm font-medium">Message {businessName ?? phone} on WhatsApp</span>
              <textarea
                className="min-h-20 rounded-lg border border-input bg-background px-3 py-2 text-sm"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                rows={3}
              />
              {error && <span className="text-sm text-destructive" role="alert">{error}</span>}
              <span className="flex items-center justify-between gap-2">
                <span className="text-xs text-muted-foreground">Sent manually from the workspace number.</span>
                <Button size="sm" disabled={busy || !draft.trim()} onClick={send}>
                  {busy ? <Loader2 className="mr-1 size-3.5 animate-spin" /> : <Send className="mr-1 size-3.5" />}
                  Send
                </Button>
              </span>
            </span>
          )}
        </span>
      )}
    </span>
  )
}
