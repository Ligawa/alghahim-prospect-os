'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, MessageSquare, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Agent inbox for live chat (§3.4). Ships disabled: until a workspace
 * admin enables chat AND names who answers, this shows the setup state
 * and the widget serves nothing. Mounted in the CRM shell as the
 * 'Live chat' view (components/media-manager.tsx + crm-sidebar).
 */
type Conversation = {
  id: string
  visitor_name: string | null
  visitor_email: string | null
  status: 'open' | 'waiting' | 'closed'
  outcome: string | null
  prospect_lead_id: string | null
  last_message_at: string
}
type Message = { id: string; sender: 'visitor' | 'agent' | 'system'; body: string; created_at: string }
type Settings = {
  enabled: boolean
  answererName: string | null
  hours: { days: number[]; start: string; end: string; timezone: string } | null
  replyWithinMinutes: number
}
type InboxData = {
  settings: Settings
  availability: { active: boolean; withinHours: boolean; message: string }
  snippet: string
  conversations: Conversation[]
  messages: Message[]
  migrationApplied: boolean
}

const inputClass = 'w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function LiveChatInbox({ workspaceId }: { workspaceId: string | null }) {
  const [data, setData] = useState<InboxData | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [answerer, setAnswerer] = useState('')

  const load = useCallback(async (conversationId?: string | null) => {
    if (!workspaceId) return
    const query = new URLSearchParams({ workspaceId })
    if (conversationId) query.set('conversationId', conversationId)
    const response = await fetch(`/api/live-chat?${query}`, { cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) { setError(body.error ?? 'Live chat could not be loaded.'); return }
    setData(body)
    setAnswerer(body.settings.answererName ?? '')
  }, [workspaceId])

  useEffect(() => { void load(selected) }, [load, selected])
  // Poll so visitor messages arrive without a manual refresh.
  useEffect(() => {
    const timer = setInterval(() => { void load(selected) }, 15_000)
    return () => clearInterval(timer)
  }, [load, selected])

  async function act(payload: Record<string, unknown>, method: 'POST' | 'PATCH' = 'POST') {
    if (!workspaceId) return
    setBusy(true)
    setError(null)
    try {
      const response = await fetch('/api/live-chat', {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, conversationId: selected, ...payload }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) setError(body.error ?? 'That did not work.')
      await load(selected)
    } finally {
      setBusy(false)
    }
  }

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Select a workspace to see website chat.</p>
  if (!data) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading live chat</p>

  const active = data.availability.active
  return (
    <div className="flex flex-col gap-5">
      <header className="flex flex-col gap-1">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Live chat</p>
        <h2 className="flex items-center gap-2 text-xl font-semibold"><MessageSquare className="size-5" />Website chat inbox</h2>
        <p className="max-w-2xl text-sm text-muted-foreground">
          {active
            ? `Chat is on, answered by ${data.settings.answererName}. ${data.availability.message}`
            : 'Chat is off. It stays off until a workspace admin enables it and names who answers — the widget shows nothing on your site until then.'}
        </p>
        {!data.migrationApplied && (
          <p className="text-sm text-destructive">The Phase 3 migration has not been applied yet, so chat tables/settings are unavailable and chat remains disabled.</p>
        )}
      </header>

      {error && <p role="alert" className="rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}

      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="font-semibold">Setup</h3>
        <div className="mt-3 flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-sm">
            Who answers website chat?
            <input className={inputClass} value={answerer} onChange={(e) => setAnswerer(e.target.value)} placeholder="Named person (required to enable)" />
          </label>
          <div className="flex flex-wrap gap-2">
            <Button disabled={busy || !answerer.trim()} onClick={() => void act({ enabled: true, answererName: answerer }, 'PATCH')}>
              {active ? 'Save answerer' : 'Enable live chat'}
            </Button>
            {data.settings.enabled && (
              <Button variant="outline" disabled={busy} onClick={() => void act({ enabled: false }, 'PATCH')}>Disable live chat</Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Paste this snippet into your website once chat is enabled. Outside set hours the widget takes a message
            instead of promising a live reply, and it never claims anyone is online.
          </p>
          <code className="overflow-x-auto rounded-xl bg-muted/60 p-3 text-xs">{data.snippet}</code>
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-border bg-card p-5">
          <h3 className="font-semibold">Conversations</h3>
          {data.conversations.length === 0
            ? <p className="mt-3 text-sm text-muted-foreground">No website chats yet.</p>
            : (
              <ul className="mt-3 flex flex-col gap-2">
                {data.conversations.map((conversation) => (
                  <li key={conversation.id}>
                    <button
                      onClick={() => setSelected(conversation.id)}
                      className={`w-full rounded-xl border px-3 py-2.5 text-left text-sm ${selected === conversation.id ? 'border-primary bg-primary/5' : 'border-border hover:bg-muted'}`}
                    >
                      <span className="font-medium">{conversation.visitor_name ?? conversation.visitor_email ?? 'Anonymous visitor'}</span>
                      <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{conversation.status}</span>
                      {conversation.outcome && <span className="ml-2 text-xs text-muted-foreground">{conversation.outcome.replaceAll('_', ' ')}</span>}
                      <span className="block text-xs text-muted-foreground">
                        {conversation.visitor_email ?? 'No email given'} · {new Date(conversation.last_message_at).toLocaleString()}
                        {conversation.prospect_lead_id ? ' · linked prospect' : ''}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section className="rounded-2xl border border-border bg-card p-5">
          <h3 className="font-semibold">Transcript</h3>
          {!selected
            ? <p className="mt-3 text-sm text-muted-foreground">Choose a conversation. Transcripts are visible only to this workspace.</p>
            : (
              <div className="mt-3 flex flex-col gap-3">
                <div className="flex max-h-80 flex-col gap-2 overflow-y-auto">
                  {data.messages.map((message) => (
                    <div
                      key={message.id}
                      className={`max-w-[85%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${
                        message.sender === 'agent'
                          ? 'self-end bg-primary text-primary-foreground'
                          : message.sender === 'system'
                            ? 'self-center bg-muted text-center text-xs text-muted-foreground'
                            : 'self-start bg-muted/70'
                      }`}
                    >
                      {message.body}
                    </div>
                  ))}
                </div>
                <textarea className={inputClass} rows={3} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply as a human — there is no chatbot." />
                <div className="flex flex-wrap gap-2">
                  <Button disabled={busy || !reply.trim()} onClick={() => { void act({ action: 'reply', body: reply }); setReply('') }}>
                    <Send />Send reply
                  </Button>
                  <Button variant="outline" disabled={busy} onClick={() => void act({ action: 'convert' })}>Convert to prospect</Button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="text-muted-foreground">Close with outcome:</span>
                  {(['answered', 'converted_to_prospect', 'spam'] as const).map((outcome) => (
                    <Button key={outcome} variant="outline" disabled={busy} onClick={() => void act({ action: 'close', outcome })}>
                      {outcome.replaceAll('_', ' ')}
                    </Button>
                  ))}
                </div>
              </div>
            )}
        </section>
      </div>
    </div>
  )
}
