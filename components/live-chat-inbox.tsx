'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { Loader2, MessageSquare, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NotificationSoundSettings } from '@/components/notification-sound-settings'
import { armSoundUnlock, playNotificationSound } from '@/lib/notification-sounds'
import { claimState } from '@/lib/live-chat'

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
  assigned_to?: string | null
  escalated_at?: string | null
  ticket_number?: string | null
  visitor_typing_at?: string | null
}
type TeamMember = { userId: string; role: string; name: string }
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
  team?: TeamMember[]
  currentUserId?: string
  messages: Message[]
  migrationApplied: boolean
}

export function isVisitorTyping(conversation: { visitor_typing_at?: string | null } | null | undefined, now = Date.now()): boolean {
  return Boolean(conversation?.visitor_typing_at && now - Date.parse(conversation.visitor_typing_at) < 6000)
}

const inputClass = 'w-full rounded-xl border border-border bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring'

export function LiveChatInbox({ workspaceId }: { workspaceId: string | null }) {
  const [data, setData] = useState<InboxData | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [reply, setReply] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [answerer, setAnswerer] = useState('')
  const [position, setPosition] = useState<'left' | 'right'>('left')
  const [copied, setCopied] = useState(false)
  const [alert, setAlert] = useState('')
  const [transferTo, setTransferTo] = useState('')
  const seenChats = useRef<Map<string, string> | null>(null)
  const seenMessages = useRef<Set<string> | null>(null)
  const lastTypingSent = useRef(0)

  const load = useCallback(async (conversationId?: string | null) => {
    if (!workspaceId) return
    const query = new URLSearchParams({ workspaceId })
    if (conversationId) query.set('conversationId', conversationId)
    const response = await fetch(`/api/live-chat?${query}`, { cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (!response.ok) { setError(body.error ?? 'Live chat could not be loaded.'); return }
    // Agent notification sound: new conversation or new visitor
    // message since last poll (first load only records the baseline).
    const chats = new Map<string, string>(
      (body.conversations ?? []).map((c: Conversation) => [c.id, c.last_message_at]),
    )
    const visitorMessages = new Set<string>(
      (body.messages ?? []).filter((m: Message) => m.sender === 'visitor').map((m: Message) => m.id),
    )
    if (seenChats.current) {
      const newChat = [...chats.keys()].some((id) => !seenChats.current?.has(id))
      const newMessage = [...visitorMessages].some((id) => !seenMessages.current?.has(id))
      const activityMoved = [...chats.entries()].some(
        ([id, at]) => seenChats.current?.has(id) && seenChats.current.get(id) !== at,
      )
      if (newChat || newMessage || activityMoved) {
        playNotificationSound()
        setAlert(newChat ? 'New website chat started.' : 'New chat message received.')
      }
    }
    seenChats.current = chats
    seenMessages.current = visitorMessages
    setData(body)
    setAnswerer(body.settings.answererName ?? '')
  }, [workspaceId])

  useEffect(() => { armSoundUnlock() }, [])
  useEffect(() => { void load(selected) }, [load, selected])
  // Poll so visitor messages arrive without a manual refresh.
  useEffect(() => {
    const timer = setInterval(() => { void load(selected) }, 3_000)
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
      if (!response.ok) { setError(body.error ?? 'That did not work.'); return }
      // Reflect assignment immediately; the poll then confirms it.
      if (body.assignedTo && selected) {
        setData((prev) => prev ? {
          ...prev,
          conversations: prev.conversations.map((c) =>
            c.id === selected ? { ...c, assigned_to: body.assignedTo, status: 'open' as const } : c),
        } : prev)
        setAlert(payload.action === 'claim' ? 'Chat claimed by you.' : 'Chat reassigned.')
      }
      if (payload.action === 'create_ticket') {
        const number = typeof body.ticketNumber === 'string' ? body.ticketNumber : null
        setAlert(number
          ? `Ticket ${number} issued${body.emailSent ? ' — confirmation emailed to the visitor.' : body.alreadyIssued ? ' (already issued for this chat).' : ' — shown in the chat; no visitor email to send to.'}`
          : 'Support ticket created from this chat.')
        if (number && selected) {
          setData((prev) => prev ? {
            ...prev,
            conversations: prev.conversations.map((c) =>
              c.id === selected ? { ...c, ticket_number: number } : c),
          } : prev)
        }
      }
      await load(selected)
    } finally {
      setBusy(false)
    }
  }

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Select a workspace to see website chat.</p>
  if (!data) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading live chat</p>

  const active = data.availability.active
  const selectedConversation = data.conversations.find((c) => c.id === selected) ?? null
  const claim = claimState(selectedConversation, data.currentUserId, data.team ?? [])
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

      {alert && (
        <p role="status" className="flex items-center justify-between rounded-xl border border-orange-300 bg-orange-50 px-4 py-3 text-sm font-medium text-orange-900 dark:border-orange-800 dark:bg-orange-950 dark:text-orange-100">
          {alert}
          <button className="text-xs underline" onClick={() => setAlert('')}>Dismiss</button>
        </p>
      )}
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
            <Button variant="outline" disabled={busy} onClick={() => void act({
              enabled: true,
              answererName: answerer.trim() || data.settings.answererName || 'Susan',
              hours: { days: [1, 2, 3, 4, 5], start: '08:00', end: '17:00', timezone: 'Africa/Nairobi' },
            }, 'PATCH')}>
              Set hours Mon–Fri 08:00–17:00 EAT
            </Button>
            {data.settings.enabled && (
              <Button variant="outline" disabled={busy} onClick={() => void act({ enabled: false }, 'PATCH')}>Disable live chat</Button>
            )}
          </div>
          <NotificationSoundSettings />
          <p className="text-sm text-muted-foreground">
            Chat hours: {data.settings.hours
              ? `Mon–Fri ${data.settings.hours.start}–${data.settings.hours.end} Africa/Nairobi`
              : 'not set — visitors are asked to leave a message'}. Outside hours the widget
            shows an offline message and takes an email for the reply.
          </p>
          <p className="text-sm text-muted-foreground">
            Paste this snippet into your website once chat is enabled. Outside set hours the widget takes a message
            instead of promising a live reply, and it never claims anyone is online. Visitors hear a soft tone
            when you reply, with a mute toggle in the chat panel.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-medium">Widget position</span>
            {(['left', 'right'] as const).map((side) => (
              <Button key={side} size="sm" variant={position === side ? 'default' : 'outline'}
                onClick={() => setPosition(side)}>
                {side === 'left' ? 'Bottom left' : 'Bottom right'}
              </Button>
            ))}
            <Button size="sm" variant="outline" onClick={() => {
              const snippet = data.snippet.replace(/data-position="(left|right)"/, `data-position="${position}"`)
              void navigator.clipboard?.writeText(
                snippet.includes('data-position') ? snippet : snippet.replace(' async', ` data-position="${position}" async`),
              ).then(() => setCopied(true))
            }}>
              {copied ? 'Copied' : 'Copy embed code'}
            </Button>
          </div>
          <code className="overflow-x-auto rounded-xl bg-muted/60 p-3 text-xs">
            {data.snippet.includes('data-position')
              ? data.snippet.replace(/data-position="(left|right)"/, `data-position="${position}"`)
              : data.snippet.replace(' async', ` data-position="${position}" async`)}
          </code>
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
                      <span aria-hidden="true" className="mr-2 inline-flex size-7 items-center justify-center rounded-full bg-orange-100 align-middle text-xs font-bold text-orange-900 dark:bg-orange-950 dark:text-orange-100">
                        {(conversation.visitor_name ?? conversation.visitor_email ?? 'A').trim().charAt(0).toUpperCase()}
                      </span>
                      <span className="font-medium">{conversation.visitor_name ?? conversation.visitor_email ?? 'Anonymous visitor'}</span>
                      {isVisitorTyping(conversation) && (
                        <span className="ml-2 rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                          typing<span className="animate-pulse">…</span>
                        </span>
                      )}
                      <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{conversation.status}</span>
                      <span className="ml-2 rounded-full bg-orange-100 px-2 py-0.5 text-xs text-orange-900 dark:bg-orange-950 dark:text-orange-100">
                        {conversation.assigned_to
                          ? `Claimed by ${(data.team ?? []).find((m) => m.userId === conversation.assigned_to)?.name ?? 'team member'}${conversation.escalated_at ? ' · escalated' : ''}`
                          : 'Unclaimed'}
                      </span>
                      {conversation.ticket_number && <span className="ml-2 rounded-full bg-orange-100 px-2 py-0.5 text-xs font-semibold text-orange-900 dark:bg-orange-950 dark:text-orange-100">{conversation.ticket_number}</span>}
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
          <h3 className="font-semibold">
            {selectedConversation
              ? `Chat with ${selectedConversation.visitor_name ?? selectedConversation.visitor_email ?? 'anonymous visitor'}`
              : 'Transcript'}
          </h3>
          {!selected
            ? <p className="mt-3 text-sm text-muted-foreground">Choose a conversation. Transcripts are visible only to this workspace.</p>
            : (
              <div className="mt-3 flex flex-col gap-3">
                <p role="status" className={`rounded-xl px-3 py-2 text-sm font-medium ${claim.claimed ? 'bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100' : 'bg-orange-50 text-orange-900 dark:bg-orange-950 dark:text-orange-100'}`}>
                  {claim.label}{selectedConversation?.escalated_at ? ' · escalated' : ''}
                </p>
                {selectedConversation?.ticket_number && (
                  <p role="status" className="rounded-xl bg-orange-50 px-3 py-2 text-sm font-semibold text-orange-900 dark:bg-orange-950 dark:text-orange-100">
                    Ticket {selectedConversation.ticket_number} issued for this chat
                  </p>
                )}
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
                      <span className="mt-1 block text-[10px] opacity-70">
                        {message.sender === 'agent' ? 'You' : message.sender === 'visitor' ? 'Visitor' : 'System'} · {new Date(message.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                  ))}
                  {isVisitorTyping(selectedConversation) && (
                    <div role="status" className="flex items-center gap-2 self-start rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:bg-emerald-950 dark:text-emerald-100">
                      Visitor is typing
                      <span className="flex gap-1" aria-hidden="true">
                        <span className="size-1.5 animate-bounce rounded-full bg-emerald-600" />
                        <span className="size-1.5 animate-bounce rounded-full bg-emerald-600 [animation-delay:150ms]" />
                        <span className="size-1.5 animate-bounce rounded-full bg-emerald-600 [animation-delay:300ms]" />
                      </span>
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {claim.showClaimButton && (
                    <Button size="sm" disabled={busy} onClick={() => void act({ action: 'claim' })}>Claim chat</Button>
                  )}
                  <select aria-label="Refer chat to" className="h-9 rounded-lg border border-input bg-background px-2 text-sm"
                    value={transferTo} onChange={(e) => setTransferTo(e.target.value)}>
                    <option value="">Refer to…</option>
                    {(data.team ?? []).filter((m) => m.userId !== data.currentUserId).map((m) => (
                      <option key={m.userId} value={m.userId}>{m.name} ({m.role.replaceAll('_', ' ')})</option>
                    ))}
                  </select>
                  <Button size="sm" variant="outline" disabled={busy || !transferTo}
                    onClick={() => void act({ action: 'transfer', toUserId: transferTo })}>Refer</Button>
                  <Button size="sm" variant="outline" disabled={busy}
                    onClick={() => void act({ action: 'escalate' })}>Escalate</Button>
                  {!selectedConversation?.ticket_number && (
                    <Button size="sm" variant="outline" disabled={busy}
                      onClick={() => void act({ action: 'create_ticket' })}>Create ticket from chat</Button>
                  )}
                </div>
                <textarea className={inputClass} rows={3} value={reply} onChange={(e) => {
                    setReply(e.target.value)
                    if (workspaceId && selected && Date.now() - lastTypingSent.current > 2500) {
                      lastTypingSent.current = Date.now()
                      void fetch('/api/live-chat', {
                        method: 'POST', headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ workspaceId, conversationId: selected, action: 'typing' }),
                      }).catch(() => {})
                    }
                  }}
                  onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && reply.trim()) { e.preventDefault(); void act({ action: 'reply', body: reply }); setReply('') } }}
                  placeholder="Reply as a human — Enter to send, Shift+Enter for a new line." />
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
