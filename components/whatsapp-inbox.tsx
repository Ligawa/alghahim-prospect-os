'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  AlertTriangle, ArrowLeft, CheckCheck, ChevronDown, Loader2, Lock, MessageSquarePlus,
  Mic, MoreVertical, Paperclip, Phone, RefreshCw, Search, SendHorizonal, Smile, Unplug, Video,
} from 'lucide-react'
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

/* WhatsApp Web palette */
const WA = {
  app: '#111b21', panel: '#202c33', panel2: '#2a3942', chatBg: '#0b141a',
  out: '#005c4b', inn: '#202c33', text: '#e9edef', muted: '#8696a0',
  green: '#00a884', badge: '#00a884', tick: '#53bdeb', hover: '#202c33',
  active: '#2a3942', divider: '#222d34', composer: '#202c33', input: '#2a3942',
}

const AVATAR_COLORS = ['#00a884', '#7f66ff', '#ff7a59', '#25d366', '#34b7f1', '#e91e63', '#ff9800', '#9c27b0']
const EMOJIS = ['😀', '😂', '😊', '😍', '🙏', '👍', '👏', '🔥', '✅', '📌', '📞', '💬', '🤝', '🎉', '❤️', '😅']

function initials(name: string) {
  const parts = name.replace(/^\+/, '').trim().split(/\s+/)
  if (/^\d+$/.test(parts[0])) return '#'
  return parts.slice(0, 2).map((p) => p[0]?.toUpperCase()).join('') || '?'
}
function avatarColor(seed: string) {
  let h = 0
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return AVATAR_COLORS[h % AVATAR_COLORS.length]
}
function chatTitle(chat: WhatsAppChat) {
  return chat.name ?? (chat.phone ? `+${chat.phone}` : chat.jid.split('@')[0])
}
function fmtListTime(iso: string | null) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const sameDay = d.toDateString() === now.toDateString()
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (sameDay) return d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  if (now.getTime() - d.getTime() < 7 * 864e5) return d.toLocaleDateString([], { weekday: 'long' })
  return d.toLocaleDateString([], { day: '2-digit', month: '2-digit', year: 'numeric' })
}
function fmtMsgTime(iso: string) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
}
function dayLabel(iso: string) {
  const d = new Date(iso)
  const now = new Date()
  const yesterday = new Date(now); yesterday.setDate(now.getDate() - 1)
  if (d.toDateString() === now.toDateString()) return 'Today'
  if (d.toDateString() === yesterday.toDateString()) return 'Yesterday'
  return d.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })
}

function Avatar({ name, seed, size = 49 }: { name: string; seed: string; size?: number }) {
  return (
    <span
      aria-hidden
      className="flex shrink-0 select-none items-center justify-center rounded-full font-medium text-white"
      style={{ width: size, height: size, background: avatarColor(seed), fontSize: size * 0.36 }}
    >
      {initials(name)}
    </span>
  )
}

/**
 * Workspace-shared manual WhatsApp channel, presented as WhatsApp Web.
 * A manager/admin connects the workspace number (QR); every member can read
 * the shared inbox and reply manually one message at a time. Sends are
 * audited per member. No automation, bulk, templates or scheduling.
 */
export function WhatsAppInbox({ workspaceId }: { workspaceId: string }) {
  const [data, setData] = useState<StatusResponse | null>(null)
  const [acknowledged, setAcknowledged] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [activeChat, setActiveChat] = useState<WhatsAppChat | null>(null)
  const [messages, setMessages] = useState<WhatsAppMessage[]>([])
  const [draft, setDraft] = useState('')
  const [newPhone, setNewPhone] = useState('')
  const [search, setSearch] = useState('')
  const [showNewChat, setShowNewChat] = useState(false)
  const [showEmoji, setShowEmoji] = useState(false)
  const [notice, setNotice] = useState('')
  const scrollRef = useRef<HTMLDivElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/integrations/whatsapp?workspaceId=${encodeURIComponent(workspaceId)}`)
      const body = (await res.json().catch(() => ({}))) as StatusResponse
      if (res.ok) { setData(body); setLoadError('') }
      else setLoadError(body.error ?? 'WhatsApp service is unavailable right now.')
    } catch {
      setLoadError('WhatsApp service is unavailable right now.')
    }
  }, [workspaceId])

  // Poll continuously: QR/status stay fresh and a transient outage
  // recovers on its own instead of dead-ending on an error screen.
  useEffect(() => {
    refresh()
    const id = setInterval(refresh, 4000)
    return () => clearInterval(id)
  }, [refresh])

  const loadMessages = useCallback(async (chat: WhatsAppChat) => {
    try {
      const res = await fetch(`/api/integrations/whatsapp?workspaceId=${encodeURIComponent(workspaceId)}&chatJid=${encodeURIComponent(chat.jid)}`)
      const body = await res.json().catch(() => ({}))
      if (res.ok) setMessages(body.messages ?? [])
    } catch { /* keep current messages; status poll surfaces outages */ }
  }, [workspaceId])

  useEffect(() => {
    if (!activeChat) { setMessages([]); return }
    if (activeChat.unreadCount > 0) {
      void fetch('/api/integrations/whatsapp', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, action: 'read', chatJid: activeChat.jid }),
      }).then(() => refresh()).catch(() => {})
    }
    loadMessages(activeChat)
    const id = setInterval(() => loadMessages(activeChat), 4000)
    return () => clearInterval(id)
  }, [activeChat, loadMessages, workspaceId, refresh])

  useEffect(() => {
    const el = scrollRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [messages, activeChat])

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
    const text = draft
    if (busy) return
    if (!text.trim()) { setError('Type a message first.'); return }
    if (!phone && !activeChat?.jid) { setError('Open a chat or enter a phone number first.'); return }
    if (status !== 'connected') { setError('WhatsApp is not connected. Connect the workspace number first, then send.'); return }
    const result = await post({ action: 'send', phone, chatJid: activeChat?.jid ?? null, body: text, humanInitiated: true })
    if (result) {
      setDraft('')
      if (activeChat) {
        setMessages((prev) => [...prev, {
          id: `local-${Date.now()}`, chatJid: activeChat.jid, fromMe: true,
          body: text, sentAt: new Date().toISOString(),
        }])
      } else {
        setNewPhone(''); setShowNewChat(false)
      }
    }
  }

  const status = data?.status ?? 'disconnected'
  const chats = useMemo(() => {
    const all = data?.chats ?? []
    const q = search.trim().toLowerCase()
    if (!q) return all
    return all.filter((c) => chatTitle(c).toLowerCase().includes(q) || (c.phone ?? '').includes(q))
  }, [data?.chats, search])

  const warningBar = data?.warning ? (
    <div className="flex items-start gap-2 px-4 py-2 text-[12px] leading-5" style={{ background: '#182229', color: WA.muted }}>
      <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
      <p><span style={{ color: '#f0b90b' }}>Manual channel:</span> {data.warning}</p>
    </div>
  ) : null

  const errorBar = (loadError || error) ? (
    <div className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-[13px]" role="alert" style={{ background: '#3b2f1a', color: '#ffd279' }}>
      <AlertTriangle className="size-4 shrink-0" />
      <span className="min-w-0 flex-1">{loadError || error}{loadError ? ' Retrying automatically…' : ''}</span>
      <button
        type="button"
        onClick={() => { setError(''); refresh() }}
        className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 font-medium text-white"
        style={{ background: WA.green }}
      >
        <RefreshCw className="size-3.5" /> Retry now
      </button>
    </div>
  ) : null

  /* ---------- Not connected: WhatsApp Web landing / QR pairing ---------- */
  if (status !== 'connected') {
    return (
      <section className="overflow-hidden rounded-lg shadow-xl" style={{ background: WA.app, color: WA.text }}>
        <div className="h-28 px-8 pt-6" style={{ background: WA.green }}>
          <p className="flex items-center gap-3 text-[15px] font-medium uppercase tracking-wide text-white">
            <span className="flex size-10 items-center justify-center rounded-full bg-white/20 text-lg">◉</span>
            WhatsApp Web
          </p>
        </div>
        {errorBar}
        <div className="mx-4 -mt-14 mb-6 rounded-md bg-white p-8 text-[#41525d] shadow-lg md:mx-10 md:p-12">
          {status === 'not_configured' ? (
            <div className="grid gap-3">
              <h2 className="text-2xl font-light text-[#41525d]">WhatsApp inbox is not set up yet</h2>
              <p className="text-[15px] leading-6">Once the worker is deployed and configured, a workspace manager will be able to connect the workspace number here.</p>
            </div>
          ) : (status === 'awaiting_qr' || status === 'connecting') ? (
            <div className="grid items-start gap-10 md:grid-cols-[1fr_auto]">
              <div>
                <h2 className="text-[28px] font-light leading-9 text-[#41525d]">Use WhatsApp on your computer</h2>
                <ol className="mt-8 grid gap-5 text-[17px] leading-7">
                  <li>1. Open WhatsApp on your phone</li>
                  <li>2. Tap <strong>Menu</strong> ⋮ or <strong>Settings</strong> ⚙ and select <strong>Linked devices</strong></li>
                  <li>3. Tap <strong>Link a device</strong></li>
                  <li>4. Point your phone at this screen to scan the QR code</li>
                </ol>
                {!data?.canManage && <p className="mt-6 text-sm">A workspace manager is connecting the workspace number…</p>}
              </div>
              <div className="justify-self-center">
                {data?.qrDataUrl
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={data.qrDataUrl} alt="WhatsApp pairing QR code" className="size-[264px]" />
                  : (
                    <div className="flex size-[264px] flex-col items-center justify-center gap-3 bg-[#f0f2f5] text-sm">
                      <Loader2 className="size-8 animate-spin" style={{ color: WA.green }} />
                      Preparing QR code…
                    </div>
                  )}
                <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-[#8696a0]">
                  <Lock className="size-3.5" /> End-to-end encrypted
                </p>
              </div>
            </div>
          ) : !data?.canManage ? (
            <div className="grid gap-3">
              <h2 className="text-2xl font-light">No WhatsApp number connected yet</h2>
              <p className="max-w-xl text-[15px] leading-6">
                Ask a workspace manager or admin to connect the workspace number — once
                connected, you will be able to read chats and send manual messages here.
              </p>
              {!data && !loadError && <p className="flex items-center gap-2 text-sm"><Loader2 className="size-4 animate-spin" /> Loading…</p>}
            </div>
          ) : (
            <div className="grid items-start gap-10 md:grid-cols-[1fr_auto]">
              <div>
                <h2 className="text-[28px] font-light leading-9">Use WhatsApp on your computer</h2>
                <ol className="mt-8 grid gap-5 text-[17px] leading-7">
                  <li>1. Open WhatsApp on your phone</li>
                  <li>2. Tap <strong>Menu</strong> ⋮ or <strong>Settings</strong> ⚙ and select <strong>Linked devices</strong></li>
                  <li>3. Tap <strong>Link a device</strong></li>
                  <li>4. Point your phone at this screen to scan the QR code</li>
                </ol>
                <label className="mt-8 flex max-w-lg items-start gap-3 text-[13px] leading-5 text-[#667781]">
                  <input type="checkbox" className="mt-0.5 size-4 accent-[#00a884]" checked={acknowledged} onChange={(e) => setAcknowledged(e.target.checked)} />
                  <span>I understand this links the workspace number as a linked device, every workspace member will be able to read these chats and send manual messages from it, it is not an official WhatsApp integration, and WhatsApp may restrict or ban the number.</span>
                </label>
              </div>
              <div className="justify-self-center text-center">
                <button
                  type="button"
                  disabled={!acknowledged || busy}
                  onClick={() => post({ action: 'connect', acknowledgedWarning: true })}
                  className="flex size-[264px] flex-col items-center justify-center gap-3 rounded-md bg-[#f0f2f5] px-6 text-[15px] font-medium text-[#008069] transition enabled:hover:bg-[#e9edef] disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {busy ? <Loader2 className="size-10 animate-spin" /> : <span className="text-6xl leading-none">▦</span>}
                  Connect workspace WhatsApp
                  <span className="text-[13px] font-normal text-[#667781]">Tick the acknowledgement, then click to show the QR code</span>
                </button>
                <p className="mt-3 flex items-center justify-center gap-1.5 text-[13px] text-[#8696a0]">
                  <Lock className="size-3.5" /> End-to-end encrypted
                </p>
              </div>
            </div>
          )}
        </div>
        {warningBar}
      </section>
    )
  }

  /* ---------- Connected: WhatsApp Web two-pane inbox ---------- */
  const grouped: { day: string; items: WhatsAppMessage[] }[] = []
  for (const m of messages) {
    const day = dayLabel(m.sentAt)
    const last = grouped[grouped.length - 1]
    if (last?.day === day) last.items.push(m)
    else grouped.push({ day, items: [m] })
  }

  return (
    <section className="overflow-hidden rounded-lg shadow-xl" style={{ background: WA.app, color: WA.text }}>
      {errorBar}
      <div className="flex h-[calc(100vh-220px)] min-h-[540px]">
        {/* Left pane: chat list */}
        <aside
          className={`${activeChat ? 'hidden md:flex' : 'flex'} w-full flex-col md:w-[30%] md:min-w-[300px] md:max-w-[420px]`}
          style={{ background: WA.app, borderRight: `1px solid ${WA.divider}` }}
        >
          <header className="flex h-[59px] items-center gap-3 px-4" style={{ background: WA.panel }}>
            <Avatar name={data?.phone ? `+${data.phone}` : 'Workspace'} seed={data?.phone ?? 'workspace'} size={40} />
            <div className="min-w-0 flex-1 leading-tight">
              <p className="truncate text-[15px]">{data?.phone ? `+${data.phone}` : 'Workspace WhatsApp'}</p>
              <p className="text-[12px]" style={{ color: WA.muted }}>shared workspace number</p>
            </div>
            <button type="button" title="New chat" aria-label="New chat" onClick={() => setShowNewChat((v) => !v)} className="rounded-full p-2 hover:bg-white/10" style={{ color: '#aebac1' }}>
              <MessageSquarePlus className="size-[22px]" />
            </button>
            {data?.canManage && (
              <button type="button" title="Disconnect" aria-label="Disconnect WhatsApp" disabled={busy} onClick={() => post({ action: 'disconnect' })} className="rounded-full p-2 hover:bg-white/10 disabled:opacity-50" style={{ color: '#aebac1' }}>
                <Unplug className="size-5" />
              </button>
            )}
          </header>

          <div className="px-3 py-2" style={{ background: WA.app }}>
            <label className="flex h-[35px] items-center gap-4 rounded-lg px-4" style={{ background: WA.panel }}>
              <Search className="size-[18px] shrink-0" style={{ color: WA.muted }} />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search or start new chat"
                className="w-full bg-transparent text-[14px] outline-none placeholder:text-[#8696a0]"
                style={{ color: WA.text }}
              />
            </label>
          </div>

          {showNewChat && (
            <div className="flex gap-2 px-3 pb-2">
              <input
                autoFocus
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="Phone with country code, e.g. 2547…"
                className="h-10 min-w-0 flex-1 rounded-lg px-3 text-[14px] outline-none placeholder:text-[#8696a0]"
                style={{ background: WA.panel, color: WA.text }}
                onKeyDown={(e) => { if (e.key === 'Enter') textareaRef.current?.focus() }}
              />
              <button
                type="button"
                disabled={!newPhone.trim()}
                onClick={() => { setActiveChat(null); textareaRef.current?.focus() }}
                className="rounded-full px-4 text-[13px] font-medium text-white disabled:opacity-50"
                style={{ background: WA.green }}
              >
                Chat
              </button>
            </div>
          )}

          <ul className="min-h-0 flex-1 overflow-y-auto">
            {chats.map((chat) => {
              const title = chatTitle(chat)
              const active = activeChat?.jid === chat.jid
              return (
                <li key={chat.jid}>
                  <button
                    type="button"
                    onClick={() => { setActiveChat(chat); setShowNewChat(false) }}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left"
                    style={{ background: active ? WA.active : 'transparent' }}
                    onMouseEnter={(e) => { if (!active) e.currentTarget.style.background = WA.hover }}
                    onMouseLeave={(e) => { if (!active) e.currentTarget.style.background = 'transparent' }}
                  >
                    <Avatar name={title} seed={chat.jid} />
                    <span className="min-w-0 flex-1 pb-1" style={{ borderBottom: `1px solid ${WA.divider}` }}>
                      <span className="flex items-baseline gap-2">
                        <span className="min-w-0 flex-1 truncate text-[16px]">{title}</span>
                        <span className="shrink-0 text-[12px]" style={{ color: chat.unreadCount > 0 ? '#00a884' : WA.muted }}>
                          {fmtListTime(chat.lastMessageAt)}
                        </span>
                      </span>
                      <span className="mt-0.5 flex items-center gap-2">
                        <span className="min-w-0 flex-1 truncate text-[13px]" style={{ color: WA.muted }}>
                          {chat.lastMessage ?? (chat.phone ? `+${chat.phone}` : '')}
                        </span>
                        {chat.unreadCount > 0 && (
                          <span className="flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[11px] font-medium text-[#111b21]" style={{ background: WA.badge }}>
                            {chat.unreadCount}
                          </span>
                        )}
                        <ChevronDown className="size-4 shrink-0" style={{ color: WA.muted }} />
                      </span>
                    </span>
                  </button>
                </li>
              )
            })}
            {chats.length === 0 && (
              <li className="px-6 py-10 text-center text-[14px]" style={{ color: WA.muted }}>
                {search ? 'No chats match your search.' : 'No chats yet. Use the new-chat icon to start one.'}
              </li>
            )}
          </ul>
          <p className="px-4 py-2 text-center text-[12px]" style={{ color: WA.muted }}>
            <Lock className="mr-1 inline size-3" /> Your personal messages are end-to-end encrypted
          </p>
        </aside>

        {/* Right pane: conversation */}
        <div className={`${activeChat || showNewChat ? 'flex' : 'hidden md:flex'} min-w-0 flex-1 flex-col`} style={{ background: WA.chatBg }}>
          {activeChat || newPhone ? (
            <>
              <header className="flex h-[59px] items-center gap-3 px-4" style={{ background: WA.panel }}>
                <button type="button" aria-label="Back to chats" onClick={() => setActiveChat(null)} className="rounded-full p-1.5 hover:bg-white/10 md:hidden" style={{ color: '#aebac1' }}>
                  <ArrowLeft className="size-5" />
                </button>
                <Avatar name={activeChat ? chatTitle(activeChat) : `+${newPhone}`} seed={activeChat?.jid ?? newPhone} size={40} />
                <div className="min-w-0 flex-1 leading-tight">
                  <p className="truncate text-[16px]">{activeChat ? chatTitle(activeChat) : `+${newPhone.replace(/^\+/, '')}`}</p>
                  <p className="truncate text-[13px]" style={{ color: WA.muted }}>
                    {activeChat?.phone ? `+${activeChat.phone}` : 'new conversation'}
                  </p>
                </div>
                {(activeChat?.phone || newPhone.replace(/\D/g, '')) && (
                  <>
                    <a href={`https://wa.me/${activeChat?.phone ?? newPhone.replace(/\D/g, '')}`} target="_blank" rel="noreferrer" aria-label="Video call in WhatsApp" title="Open in WhatsApp to video call" className="hidden items-center gap-1 rounded-full px-3 py-1.5 hover:bg-white/10 sm:flex" style={{ background: WA.panel2, color: '#aebac1' }}>
                      <Video className="size-5" /><ChevronDown className="size-4" />
                    </a>
                    <a href={`tel:+${activeChat?.phone ?? newPhone.replace(/\D/g, '')}`} aria-label="Voice call" title="Call this number" className="rounded-full p-2 hover:bg-white/10" style={{ color: '#aebac1' }}>
                      <Phone className="size-5" />
                    </a>
                  </>
                )}
                <button type="button" aria-label="Search in conversation" title="Search chats" onClick={() => setActiveChat(null)} className="hidden rounded-full p-2 hover:bg-white/10 sm:block" style={{ color: '#aebac1' }}>
                  <Search className="size-5" />
                </button>
                <button type="button" aria-label="Conversation options" title={data?.canManage ? 'Disconnect is in the chat list header' : 'Shared workspace channel'} onClick={() => setNotice('Shared workspace number — every send is recorded against you.')} className="rounded-full p-2 hover:bg-white/10" style={{ color: '#aebac1' }}>
                  <MoreVertical className="size-5" />
                </button>
              </header>

              <div
                ref={scrollRef}
                className="min-h-0 flex-1 overflow-y-auto px-4 py-4 md:px-[7%]"
                style={{
                  backgroundColor: WA.chatBg,
                  backgroundImage: 'radial-gradient(rgba(233,237,239,0.045) 1px, transparent 1px), radial-gradient(rgba(233,237,239,0.03) 1px, transparent 1px)',
                  backgroundSize: '26px 26px, 42px 42px',
                  backgroundPosition: '0 0, 13px 21px',
                }}
              >
                <div className="mx-auto mb-4 w-fit max-w-[90%] rounded-lg px-3 py-1.5 text-center text-[12px] leading-5 shadow" style={{ background: '#182229', color: '#ffd279' }}>
                  <Lock className="mr-1 inline size-3" />
                  Messages are end-to-end encrypted. Manual one-to-one only — no automation or bulk sending.
                </div>
                {grouped.map((group) => (
                  <div key={group.day}>
                    <div className="my-3 flex justify-center">
                      <span className="rounded-lg px-3 py-1 text-[12px] uppercase shadow" style={{ background: '#182229', color: WA.muted }}>{group.day}</span>
                    </div>
                    {group.items.map((message) => (
                      <div key={message.id} className={`mb-1 flex ${message.fromMe ? 'justify-end' : 'justify-start'}`}>
                        <div
                          className="relative max-w-[85%] rounded-lg px-2.5 pb-1.5 pt-2 text-[14.5px] leading-[19px] shadow sm:max-w-[65%]"
                          style={{
                            background: message.fromMe ? WA.out : WA.inn,
                            color: WA.text,
                            borderTopRightRadius: message.fromMe ? 0 : 8,
                            borderTopLeftRadius: message.fromMe ? 8 : 0,
                          }}
                        >
                          <span
                            aria-hidden
                            className="absolute top-0 size-2"
                            style={{
                              [message.fromMe ? 'right' : 'left']: -7,
                              background: message.fromMe ? WA.out : WA.inn,
                              clipPath: message.fromMe ? 'polygon(0 0, 100% 0, 0 100%)' : 'polygon(0 0, 100% 0, 100% 100%)',
                            } as React.CSSProperties}
                          />
                          <span className="whitespace-pre-wrap break-words">{message.body}</span>
                          <span className="float-right ml-3 mt-2 inline-flex items-center gap-1 text-[11px] leading-none" style={{ color: 'rgba(233,237,239,0.6)' }}>
                            {fmtMsgTime(message.sentAt)}
                            {message.fromMe && <CheckCheck className="size-4" style={{ color: WA.tick }} />}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
                {messages.length === 0 && activeChat && (
                  <p className="mt-10 text-center text-[13px]" style={{ color: WA.muted }}>No messages in this chat yet.</p>
                )}
              </div>

              {notice && (
                <div className="flex items-center gap-3 px-4 py-2 text-[13px]" style={{ background: '#182229', color: WA.muted }}>
                  <span className="flex-1">{notice}</span>
                  <button type="button" onClick={() => setNotice('')} className="font-medium" style={{ color: WA.green }}>Dismiss</button>
                </div>
              )}

              {error && (
                <div className="flex items-center gap-3 px-4 py-2 text-[13px]" role="alert" style={{ background: '#3b2f1a', color: '#ffd279' }}>
                  <AlertTriangle className="size-4 shrink-0" /><span className="flex-1">{error}</span>
                  <button type="button" onClick={() => setError('')} className="font-medium" style={{ color: WA.green }}>Dismiss</button>
                </div>
              )}
              <footer className="relative flex items-end gap-1 px-3 py-2" style={{ background: WA.composer }}>
                {showEmoji && (
                  <div className="absolute bottom-[68px] left-3 z-10 grid grid-cols-8 gap-1 rounded-lg p-3 shadow-xl" style={{ background: WA.panel }}>
                    {EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        aria-label={`Insert ${emoji}`}
                        className="rounded p-1.5 text-[22px] leading-none hover:bg-white/10"
                        onClick={() => { setDraft((d) => d + emoji); textareaRef.current?.focus() }}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" aria-label="Emoji" title="Emoji" onClick={() => setShowEmoji((v) => !v)} className="mb-1 rounded-full p-2.5 hover:bg-white/10" style={{ color: '#aebac1' }}>
                  <Smile className="size-6" />
                </button>
                <button type="button" aria-label="Attach" title="Attach" onClick={() => setNotice('Attachments are not supported yet — text messages only.')} className="mb-1 rounded-full p-2.5 hover:bg-white/10" style={{ color: '#aebac1' }}>
                  <Paperclip className="size-6 -rotate-45" />
                </button>
                <textarea
                  ref={textareaRef}
                  value={draft}
                  onChange={(e) => { setDraft(e.target.value); if (error) setError('') }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendManual() }
                  }}
                  placeholder="Type a message"
                  rows={1}
                  className="max-h-28 min-h-[44px] flex-1 resize-none rounded-3xl px-4 py-3 text-[15px] leading-5 outline-none placeholder:text-[#8696a0]"
                  style={{ background: WA.input, color: WA.text }}
                />
                {draft.trim() ? (
                  <button
                    type="button"
                    aria-label="Send message"
                    disabled={busy}
                    onClick={sendManual}
                    className="mb-0.5 flex size-[46px] shrink-0 items-center justify-center rounded-full text-white disabled:opacity-50"
                    style={{ background: WA.green }}
                  >
                    {busy ? <Loader2 className="size-5 animate-spin" /> : <SendHorizonal className="size-5" />}
                  </button>
                ) : (
                  <button type="button" aria-label="Voice message" title="Voice message" onClick={() => setNotice('Voice notes are not supported yet — type your message instead.')} className="mb-0.5 flex size-[46px] shrink-0 items-center justify-center rounded-full text-white" style={{ background: WA.green }}>
                    <Mic className="size-5" />
                  </button>
                )}
              </footer>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-8 text-center" style={{ background: '#222e35', borderBottom: `6px solid ${WA.green}` }}>
              <div className="flex size-40 items-center justify-center rounded-full text-7xl" style={{ background: '#2a3942', color: WA.muted }}>◉</div>
              <h2 className="mt-8 text-[32px] font-light" style={{ color: '#d1d7db' }}>WhatsApp Web</h2>
              <p className="mt-4 max-w-md text-[14px] leading-6" style={{ color: WA.muted }}>
                Send and receive messages from the shared workspace number, manually,
                one conversation at a time. Select a chat to start.
              </p>
              <p className="mt-10 flex items-center gap-1.5 text-[13px]" style={{ color: WA.muted }}>
                <Lock className="size-3.5" /> End-to-end encrypted
              </p>
            </div>
          )}
        </div>
      </div>
      {warningBar}
    </section>
  )
}
