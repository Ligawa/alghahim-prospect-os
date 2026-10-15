'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ConversationProvider, useConversationClientTool, useConversationControls, useConversationInput, useConversationMode, useConversationStatus } from '@elevenlabs/react'
import { CalendarCheck, Headphones, Mic, MicOff, Phone, PhoneOff, Send, X } from 'lucide-react'

const CONTACT_PLANS = ['starter', 'growth', 'professional', 'enterprise', 'not-sure']
const MEETING_LABELS: Record<string, string> = { product_demo: 'Product demo', phone_call: 'Phone call', onboarding_session: 'Onboarding session', support_session: 'Support session' }

type Opening = { date: string; label: string; slots: string[] }
type CompletedAction = { id: number; kind: 'meeting' | 'message'; title: string; detail: string }

async function requestJson(url: string, payload?: Record<string, unknown>) {
  const response = await fetch(url, payload ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) } : undefined)
  const data = await response.json().catch(() => null)
  return { ok: response.ok, data }
}

function describeOpenings(openings: Opening[]) {
  return openings.map((day) => `${day.label} (${day.date}): ${day.slots.join(', ')}`).join('. ')
}

function asText(value: unknown) {
  return typeof value === 'string' ? value : undefined
}

const PAGE_ROUTES: Record<string, { href: string; label: string }> = {
  pricing: { href: '/pricing', label: 'the pricing page' },
  features: { href: '/#features', label: 'the features section' },
  directory: { href: '/directory', label: 'the business directory' },
  list_business: { href: '/directory/join', label: 'the free directory listing form' },
  login: { href: '/login', label: 'the sign in page' },
}

function useCallTimer(active: boolean) {
  const [seconds, setSeconds] = useState(0)
  useEffect(() => {
    if (!active) {
      setSeconds(0)
      return
    }
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000)
    return () => clearInterval(timer)
  }, [active])
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
}

function CallPanel({ onClose }: { onClose: () => void }) {
  const { startSession, endSession } = useConversationControls()
  const { status, message } = useConversationStatus()
  const { isSpeaking } = useConversationMode()
  const { isMuted, setMuted } = useConversationInput()
  const [starting, setStarting] = useState(false)
  const [error, setError] = useState('')
  const [closing, setClosing] = useState(false)
  const [actions, setActions] = useState<CompletedAction[]>([])
  const [detailRequest, setDetailRequest] = useState<{ resolve: (value: string) => void } | null>(null)
  const [typedEmail, setTypedEmail] = useState('')
  const [typedPhone, setTypedPhone] = useState('')
  const connected = status === 'connected'
  const connecting = starting || status === 'connecting'
  const timer = useCallTimer(connected)
  const router = useRouter()

  function recordAction(action: Omit<CompletedAction, 'id'>) {
    setActions((current) => [...current, { ...action, id: Date.now() }])
  }

  useConversationClientTool('open_contact_form', (params: { plan?: string; name?: string; email?: string; company?: string; phone?: string; message?: string }) => {
    const query = new URLSearchParams({ plan: params?.plan && CONTACT_PLANS.includes(params.plan) ? params.plan : 'not-sure' })
    for (const key of ['name', 'email', 'company', 'phone', 'message'] as const) {
      const value = asText(params?.[key])?.trim()
      if (value) query.set(key, value.slice(0, 1000))
    }
    router.push(`/contact?${query.toString()}`)
    return 'The contact form is now open on the caller\'s screen, filled in with what they told you. They can review it and press send.'
  })

  useConversationClientTool('get_current_time', () => {
    const now = new Date()
    const nairobi = new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Nairobi', dateStyle: 'full', timeStyle: 'short' }).format(now)
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Nairobi' }).format(now)
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
    const local = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeStyle: 'short' }).format(now)
    return `East Africa Time (Nairobi) right now: ${nairobi}. Today's date there is ${today}. The caller's browser timezone is ${zone}, where it is ${local}.`
  })

  useConversationClientTool('check_meeting_availability', async (params: { date?: string }) => {
    try {
      const date = asText(params?.date)?.trim()
      const { ok, data } = await requestJson(date ? `/api/meetings?date=${encodeURIComponent(date)}` : '/api/meetings')
      if (!ok) return data?.error ?? 'Availability could not be loaded. Offer the contact form instead.'
      if (date) {
        if (data.slots.length) return `Open times on ${data.label} (East Africa Time, 24-hour): ${data.slots.join(', ')}. Offer two or three.`
        const next = data.next?.length ? ` The next openings are: ${describeOpenings(data.next)}.` : ' There are no openings in the next 30 days.'
        return `No openings on ${data.label}.${next}`
      }
      return data.next?.length ? `Next openings (East Africa Time): ${describeOpenings(data.next)}.` : 'There are no openings in the next 30 days. Offer a message to the team instead.'
    } catch {
      return 'Availability could not be loaded. Offer the contact form instead.'
    }
  })

  useConversationClientTool('collect_meeting_contact_details', () => new Promise((resolve) => {
    setTypedEmail('')
    setTypedPhone('')
    setDetailRequest({ resolve })
  }))

  useConversationClientTool('book_meeting', async (params: Record<string, unknown>) => {
    try {
      const { ok, data } = await requestJson('/api/meetings', {
        meetingType: params?.meeting_type,
        date: asText(params?.date),
        time: asText(params?.time),
        name: asText(params?.name),
        email: asText(params?.email) ?? asText(params?.email_address) ?? asText(params?.emailAddress),
        phone: asText(params?.phone) ?? asText(params?.phone_number) ?? asText(params?.phoneNumber),
        company: asText(params?.company),
        notes: asText(params?.notes),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      })
      if (!ok) {
        const alternatives = data?.slots?.length ? ` Open times that day: ${data.slots.join(', ')}.` : data?.next?.length ? ` Next openings: ${describeOpenings(data.next)}.` : ''
        return `The meeting was not booked: ${data?.error ?? 'something went wrong.'}${alternatives}`
      }
      recordAction({ kind: 'meeting', title: `${data.typeLabel} booked`, detail: data.when })
      return `Booked: ${data.typeLabel} on ${data.when}. ${data.emailSent ? `A confirmation email with a calendar invite was sent to ${asText(params?.email)}.` : 'The team will email a confirmation shortly.'}`
    } catch {
      return 'The meeting could not be booked because of a connection problem. Offer to try again or use the contact form.'
    }
  })

  useConversationClientTool('submit_contact_form', async (params: Record<string, unknown>) => {
    try {
      const { ok, data } = await requestJson('/api/contact', {
        topic: asText(params?.topic),
        name: asText(params?.name),
        email: asText(params?.email),
        company: asText(params?.company),
        message: asText(params?.message),
        phone: asText(params?.phone),
        teamSize: asText(params?.team_size),
        plan: asText(params?.plan),
      })
      if (!ok) return `The message was not sent: ${data?.error ?? 'something went wrong.'} Fix it with the caller or offer the contact form.`
      recordAction({ kind: 'message', title: 'Message sent to the team', detail: 'They reply within one business day.' })
      return 'The message was sent. The Alghahim team will reply by email within one business day.'
    } catch {
      return 'The message could not be sent because of a connection problem. Offer to try again or open the contact form.'
    }
  })

  useConversationClientTool('open_page', (params: { page?: string }) => {
    const target = params?.page ? PAGE_ROUTES[params.page] : undefined
    if (!target) return 'That page does not exist. Offer the contact form instead.'
    router.push(target.href)
    return `${target.label} is now open on the caller's screen.`
  })

  useConversationClientTool('end_call', () => {
    setClosing(true)
    return 'The call will close once you finish your goodbye.'
  })

  useEffect(() => {
    if (status === 'disconnected') setStarting(false)
  }, [status])

  useEffect(() => {
    if (!closing) return
    const maxWait = window.setTimeout(finishCall, 9000)
    const settle = isSpeaking ? undefined : window.setTimeout(finishCall, 2500)
    return () => {
      window.clearTimeout(maxWait)
      if (settle) window.clearTimeout(settle)
    }
  // finishCall only calls stable callbacks; re-run when Wilson starts or stops speaking
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [closing, isSpeaking])

  async function startCall() {
    setError('')
    setStarting(true)
    if (!navigator.mediaDevices?.getUserMedia) {
      setStarting(false)
      setError('Voice calls need a secure (https) connection and a browser with microphone support.')
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      stream.getTracks().forEach((track) => track.stop())
    } catch (cause) {
      setStarting(false)
      const name = cause instanceof DOMException ? cause.name : ''
      if (name === 'NotFoundError' || name === 'OverconstrainedError') {
        setError('No microphone was found. Connect a microphone, then call Wilson again.')
      } else if (name === 'NotReadableError') {
        setError('Your microphone is being used by another app. Close it, then call Wilson again.')
      } else if (window.self !== window.top) {
        setError('This page is embedded and the microphone is blocked. Open the site in its own browser tab to call Wilson.')
      } else {
        setError('Microphone access is blocked. Click the lock icon in the address bar, allow the microphone, then call Wilson again.')
      }
      return
    }
    try {
      const response = await fetch('/api/support/voice/session', { method: 'POST' })
      const data = await response.json().catch(() => null)
      if (!response.ok || !data?.token) throw new Error(data?.error ?? 'Wilson is unavailable right now.')
      startSession({ conversationToken: data.token, connectionType: 'webrtc' })
    } catch (cause) {
      setStarting(false)
      setError(cause instanceof Error ? cause.message : 'Wilson is unavailable right now.')
    }
  }

  function hangUp() {
    endSession()
    setStarting(false)
  }

  function finishCall() {
    setClosing(false)
    hangUp()
    onClose()
  }

  function close() {
    if (connected || connecting) hangUp()
    onClose()
  }

  const label = connected ? (isSpeaking ? 'Wilson is speaking' : 'Wilson is listening') : connecting ? 'Connecting to Wilson...' : 'Ready to call'
  const failure = error || (status === 'error' ? (message ?? 'The call could not be connected. Please try again.') : '')

  return (
    <section aria-label="Wilson live voice support" className="max-h-[calc(100vh-7.5rem)] w-[min(340px,calc(100vw-2rem))] overflow-y-auto rounded-2xl border border-border bg-card shadow-xl">
      <header className="flex items-center justify-between border-b border-border bg-primary px-4 py-3 text-primary-foreground">
        <div className="flex items-center gap-2">
          <span className="flex size-8 items-center justify-center rounded-full bg-primary-foreground/15"><Headphones className="size-4" /></span>
          <div>
            <p className="text-sm font-semibold">Wilson</p>
            <p className="text-xs text-primary-foreground/75">Live voice support</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          {(connected || connecting) && (
            <button type="button" onClick={hangUp} aria-label="End call" className="flex h-8 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full bg-red-600 px-3 text-xs font-semibold text-white hover:bg-red-700">
              <PhoneOff className="size-3.5" /> {connected ? 'End call' : 'Cancel'}
            </button>
          )}
          <button type="button" aria-label="Close voice support" onClick={close} className="rounded-md p-1 hover:bg-primary-foreground/15"><X className="size-4" /></button>
        </div>
      </header>

      <div className="flex flex-col items-center gap-3 px-6 py-4">
        <div className="relative flex size-16 items-center justify-center">
          {connected && isSpeaking && <span className="absolute inset-0 animate-ping rounded-full bg-primary/20" />}
          {connected && !isSpeaking && !isMuted && <span className="absolute inset-1 animate-pulse rounded-full bg-primary/10" />}
          <span className={`relative flex size-14 items-center justify-center rounded-full text-xl font-semibold ${connected ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>W</span>
        </div>
        <div className="text-center" aria-live="polite">
          <p className="text-sm font-medium">{label}</p>
          <p className="mt-1 text-xs text-muted-foreground">{connected ? timer : 'Voice only. Speak after Wilson greets you.'}</p>
        </div>

        {connected || connecting ? (
          <div className="flex items-center gap-4">
            {connected && (
              <button type="button" onClick={() => setMuted(!isMuted)} aria-pressed={isMuted} aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'} className={`flex size-12 items-center justify-center rounded-full border transition-colors ${isMuted ? 'border-destructive bg-destructive/10 text-destructive' : 'border-border bg-background hover:bg-muted'}`}>
                {isMuted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
              </button>
            )}
            <button type="button" onClick={hangUp} aria-label="End call" className="flex h-12 items-center gap-2 whitespace-nowrap rounded-full bg-red-600 px-6 text-sm font-medium text-white hover:bg-red-700">
              <PhoneOff className="size-5" /> {connected ? 'End call' : 'Cancel call'}
            </button>
          </div>
        ) : (
          <button type="button" onClick={startCall} disabled={connecting} className="flex h-12 items-center gap-2 rounded-full bg-primary px-6 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60">
            <Phone className="size-5" /> {connecting ? 'Connecting...' : 'Talk to Wilson'}
          </button>
        )}

        {detailRequest && (
          <form onSubmit={(event) => { event.preventDefault(); const email = typedEmail.trim().toLowerCase(); const phone = typedPhone.trim(); if (!email || !email.includes('@')) return; detailRequest.resolve(JSON.stringify({ email, phone })); setDetailRequest(null) }} className="w-full space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-3 text-left">
            <div><p className="text-sm font-semibold">Enter your meeting details</p><p className="mt-1 text-xs text-muted-foreground">Type these details so Wilson records them accurately.</p></div>
            <label className="block text-xs font-medium">Email address<input required type="email" value={typedEmail} onChange={(event) => setTypedEmail(event.target.value)} autoComplete="email" className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" placeholder="you@example.com" /></label>
            <label className="block text-xs font-medium">Phone number<input type="tel" value={typedPhone} onChange={(event) => setTypedPhone(event.target.value)} autoComplete="tel" className="mt-1 h-10 w-full rounded-md border border-border bg-background px-3 text-sm" placeholder="+254 700 000 000" /></label>
            <button type="submit" className="h-9 w-full rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground">Continue</button>
          </form>
        )}

        {actions.length > 0 && (
          <ul aria-label="Completed during this call" className="flex w-full flex-col gap-2">
            {actions.map((action) => (
              <li key={action.id} className="flex items-start gap-2 rounded-lg border border-border bg-muted/50 px-3 py-2 text-left">
                {action.kind === 'meeting' ? <CalendarCheck className="mt-0.5 size-4 shrink-0 text-primary" /> : <Send className="mt-0.5 size-4 shrink-0 text-primary" />}
                <div className="min-w-0">
                  <p className="text-xs font-semibold">{action.title}</p>
                  <p className="text-xs text-muted-foreground">{action.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        )}

        {failure && <p role="alert" className="text-center text-xs text-destructive">{failure}</p>}
        <p className="text-center text-[11px] leading-snug text-muted-foreground">AI voice assistant. Calls last up to 10 minutes. Never share passwords or card details.</p>
      </div>
    </section>
  )
}

export function VoiceSupport() {
  const [open, setOpen] = useState(false)
  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <ConversationProvider>
          <CallPanel onClose={() => setOpen(false)} />
        </ConversationProvider>
      )}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label={open ? 'Close voice support' : 'Open voice support'} className="flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105">
        <Phone className="size-5" />
      </button>
    </div>
  )
}
