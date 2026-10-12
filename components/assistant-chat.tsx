'use client'

import { DefaultChatTransport } from 'ai'
import { useChat } from '@ai-sdk/react'
import { FormEvent, useState } from 'react'
import { Bot, Send, X } from 'lucide-react'

function formatAssistantText(text: string) {
  const normalized = text
    .replace(/\r/g, '')
    .replace(/\s+(?=#{1,3}\s)/g, '\n\n')
    .replace(/\s+(?=(?:[-*]|\d+[.)])\s)/g, '\n')
  const blocks = normalized.split(/\n{2,}/).map(block => block.trim()).filter(Boolean)

  return blocks.map((block, blockIndex) => {
    const lines = block.split('\n').map(line => line.trim()).filter(Boolean)
    const isList = lines.every(line => /^[-*]\s+/.test(line) || /^\d+[.)]\s+/.test(line))
    const inline = (value: string) => value.split(/(\*\*[^*]+\*\*)/g).map((part, index) => part.startsWith('**') && part.endsWith('**') ? <strong key={index}>{part.slice(2, -2)}</strong> : <span key={index}>{part}</span>)

    if (isList) return <ul key={blockIndex} className="list-disc space-y-1 pl-5">{lines.map((line, index) => <li key={index}>{inline(line.replace(/^(?:[-*]|\d+[.)])\s+/, ''))}</li>)}</ul>
    if (/^#{1,3}\s+/.test(lines[0])) return <h3 key={blockIndex} className="font-semibold">{inline(lines[0].replace(/^#{1,3}\s+/, ''))}</h3>
    return <p key={blockIndex} className="leading-6">{lines.map((line, index) => <span key={index}>{index > 0 && <br />}{inline(line)}</span>)}</p>
  })
}

export function AssistantChat() {
  const [open, setOpen] = useState(false)
  const [input, setInput] = useState('')
  const [suggestions, setSuggestions] = useState<string[]>([])
  const [suggestionError, setSuggestionError] = useState('')
  const { messages, sendMessage, status, error, regenerate } = useChat({ transport: new DefaultChatTransport({ api: '/api/assistant' }) })
  const busy = status === 'submitted' || status === 'streaming'

  async function openAssistant() {
    setOpen(true)
    if (suggestions.length > 0) return
    setSuggestionError('')
    try {
      const response = await fetch('/api/assistant/suggestions', { cache: 'no-store', signal: AbortSignal.timeout(10000) })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(body.error || `Suggestions failed (${response.status}).`)
      setSuggestions(Array.isArray(body.suggestions) ? body.suggestions : [])
    } catch (reason) {
      console.error('[v0] Assistant suggestions failed:', reason)
      setSuggestionError(reason instanceof Error ? reason.message : 'Suggestions could not be loaded.')
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    if (!input.trim() || busy) return
    sendMessage({ text: input.trim() })
    setInput('')
  }

  return <>
    <button type="button" onClick={() => void openAssistant()} className="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-primary px-4 py-3 text-sm font-semibold text-primary-foreground shadow-lg hover:opacity-90" aria-label="Open AI assistant"><Bot className="size-4" />Ask Prospect OS</button>
    {open && <section className="fixed inset-x-4 bottom-20 z-50 flex max-h-[70vh] flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-2xl sm:left-auto sm:right-5 sm:w-[400px]" aria-label="Prospect OS AI assistant">
      <header className="flex items-center justify-between border-b border-border px-4 py-3"><div><p className="font-semibold">Prospect OS assistant</p><p className="text-xs text-muted-foreground">Ask about tasks, leads, campaigns, or revenue.</p></div><button type="button" onClick={() => setOpen(false)} aria-label="Close assistant"><X className="size-4" /></button></header>
      <div className="min-h-48 flex-1 space-y-3 overflow-y-auto p-4 text-sm">{messages.length === 0 && <div className="space-y-2">{suggestions.length > 0 ? suggestions.map(suggestion => <button key={suggestion} type="button" onClick={() => { setInput(suggestion); }} className="block w-full rounded-xl bg-muted p-3 text-left hover:bg-muted/80">{suggestion}</button>) : suggestionError ? <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-destructive">{suggestionError}<button type="button" className="ml-2 underline" onClick={() => { setSuggestions([]); void openAssistant(); }}>Retry</button></div> : <p className="rounded-xl bg-muted p-3">Preparing suggestions from your workspace...</p>}</div>}{messages.map(message => <div key={message.id} className={message.role === 'user' ? 'ml-8 rounded-xl bg-primary p-3 text-primary-foreground' : 'mr-4 rounded-xl bg-muted p-3'}>{message.parts.map((part, index) => part.type === 'text' ? <div key={index} className="space-y-3">{message.role === 'assistant' ? formatAssistantText(part.text) : <p className="leading-6">{part.text}</p>}</div> : null)}</div>)}{error && <div className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive">The assistant could not respond. Please try again. <button type="button" className="ml-2 underline" onClick={() => void regenerate()}>Retry</button></div>}</div>
      <form onSubmit={submit} className="flex gap-2 border-t border-border p-3"><input value={input} onChange={event => setInput(event.target.value)} placeholder="Ask a question..." className="min-w-0 flex-1 rounded-lg border border-input bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring" aria-label="Ask the assistant" /><button type="submit" disabled={busy || !input.trim()} className="rounded-lg bg-primary p-2 text-primary-foreground disabled:opacity-50" aria-label="Send question"><Send className="size-4" /></button></form>
    </section>}
  </>
}
