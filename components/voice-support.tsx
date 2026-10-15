'use client'

import { useRef, useState } from 'react'
import { Headphones, Mic, MicOff, Phone, Send, Volume2, X } from 'lucide-react'

export function VoiceSupport() {
  const [open, setOpen] = useState(false)
  const [listening, setListening] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [reply, setReply] = useState('')
  const [error, setError] = useState('')
  const recognition = useRef<SpeechRecognition | null>(null)
  const microphone = useRef<MediaStream | null>(null)

  async function startListening() {
    const SpeechRecognitionApi = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!SpeechRecognitionApi) {
      setError('Voice input is not supported in this browser. You can type your question instead.')
      return
    }
    let stream: MediaStream
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      microphone.current = stream
    } catch {
      setError('Microphone access was blocked. Allow microphone access in your browser, then press Talk to Wilson again.')
      return
    }
    const instance = new SpeechRecognitionApi()
    instance.lang = 'en-KE'
    instance.interimResults = false
    instance.continuous = false
    instance.onstart = () => setListening(true)
    instance.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript ?? ''
      setMessage(transcript)
      void askWilson(transcript)
    }
    instance.onerror = (event) => {
      setListening(false)
      const code = typeof event === 'object' && event !== null && 'error' in event ? String(event.error) : ''
      setError(code === 'not-allowed' || code === 'service-not-allowed' ? 'Microphone access was blocked. Allow microphone access in your browser, then press Talk to Wilson again.' : 'We could not hear you. Check your microphone and try again, or type your question below.')
    }
    instance.onend = () => {
      setListening(false)
      microphone.current?.getTracks().forEach((track) => track.stop())
      microphone.current = null
    }
    recognition.current = instance
    setError('')
    try {
      instance.start()
    } catch {
      setListening(false)
      setError('Wilson could not start the microphone. Type your question below or try the voice button again.')
    }
  }

  function stopListening() {
    recognition.current?.stop()
    setListening(false)
  }

  async function askWilson(value = message) {
    const question = value.trim()
    if (!question || busy) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch('/api/support/voice', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ message: question }) })
      if (!response.ok) throw new Error((await response.json().catch(() => null))?.error ?? 'Wilson is unavailable right now.')
      const spokenReply = decodeURIComponent(response.headers.get('X-Support-Reply') ?? '')
      setReply(spokenReply)
      const audio = new Audio(URL.createObjectURL(await response.blob()))
      audio.play().catch(() => setError('Your browser blocked audio playback. Press play in the browser or try again.'))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Wilson is unavailable right now.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="fixed bottom-5 right-5 z-50 flex flex-col items-end gap-3">
      {open && (
        <section aria-label="Wilson voice support" className="w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-border bg-card shadow-xl">
          <header className="flex items-center justify-between border-b border-border bg-primary px-4 py-3 text-primary-foreground">
            <div className="flex items-center gap-2"><span className="flex size-8 items-center justify-center rounded-full bg-primary-foreground/15"><Headphones className="size-4" /></span><div><p className="text-sm font-semibold">Wilson voice support</p><p className="text-xs text-primary-foreground/75">Alghahim support assistant</p></div></div>
            <button type="button" aria-label="Close voice support" onClick={() => setOpen(false)} className="rounded-md p-1 hover:bg-primary-foreground/15"><X className="size-4" /></button>
          </header>
          <div className="flex flex-col gap-4 p-4">
            <p className="text-sm leading-6 text-muted-foreground">Ask about your workspace, prospects, campaigns, plans or billing. Allow microphone access to speak with Wilson.</p>
            {reply && <div className="rounded-xl bg-muted px-3 py-2 text-sm leading-5"><div className="mb-1 flex items-center gap-1 text-xs font-medium text-primary"><Volume2 className="size-3" /> Wilson</div>{reply}</div>}
            <div className="flex gap-2"><input aria-label="Ask Wilson a question" value={message} onChange={(event) => setMessage(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.keyCode !== 229) void askWilson() }} placeholder="Ask Wilson..." className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" /><button type="button" aria-label="Send question" disabled={busy || !message.trim()} onClick={() => void askWilson()} className="rounded-lg bg-primary px-3 text-primary-foreground disabled:opacity-50"><Send className="size-4" /></button></div>
            <button type="button" onClick={listening ? stopListening : startListening} disabled={busy} className={`flex h-11 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors ${listening ? 'border-destructive bg-destructive/10 text-destructive' : 'border-primary/30 bg-primary/5 text-primary hover:bg-primary/10'}`}><span className="relative flex size-7 items-center justify-center rounded-full bg-current/10">{listening ? <MicOff className="size-4" /> : <Mic className="size-4" />}</span>{listening ? 'Listening...' : busy ? 'Wilson is responding...' : 'Talk to Wilson'}</button>
            {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
            <p className="text-center text-[11px] text-muted-foreground">Voice responses use Wilson Voice 1. Do not share passwords or payment details.</p>
          </div>
        </section>
      )}
      <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open} aria-label="Open voice support" className="flex size-14 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg transition-transform hover:scale-105"><Phone className="size-5" /></button>
    </div>
  )
}

declare global {
  interface Window { SpeechRecognition?: new () => SpeechRecognition; webkitSpeechRecognition?: new () => SpeechRecognition }
  interface SpeechRecognition extends EventTarget { lang: string; interimResults: boolean; continuous: boolean; onstart: (() => void) | null; onresult: ((event: SpeechRecognitionEvent) => void) | null; onerror: ((event: SpeechRecognitionErrorEvent) => void) | null; onend: (() => void) | null; start(): void; stop(): void }
  interface SpeechRecognitionEvent { results: { [index: number]: { [index: number]: { transcript: string } } } }
  interface SpeechRecognitionErrorEvent { error?: string }
}
