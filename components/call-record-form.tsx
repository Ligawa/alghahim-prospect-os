'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'

export function CallRecordForm({ leadId }: { leadId: string }) {
  const [open, setOpen] = useState(false)
  const [summary, setSummary] = useState('')
  const [outcome, setOutcome] = useState('connected')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')

  async function save() {
    if (!summary.trim()) return
    setBusy(true)
    setNotice('')
    const response = await fetch('/api/activities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, eventType: 'call', details: { summary: summary.trim(), outcome } }) })
    setBusy(false)
    if (!response.ok) { setNotice('Unable to record this call.'); return }
    setSummary('')
    setOutcome('connected')
    setOpen(false)
    setNotice('Call recorded.')
    window.dispatchEvent(new CustomEvent('prospect-activity-recorded', { detail: { leadId } }))
  }

  return <section className="mb-6 rounded-2xl border border-border bg-card p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Call log</p><h3 className="mt-1 text-lg font-semibold">Record work on this prospect</h3><p className="mt-1 text-sm text-muted-foreground">Keep the conversation, outcome and next step attached to the prospect.</p></div><Button variant={open ? 'outline' : 'default'} onClick={() => setOpen((value) => !value)}>{open ? 'Cancel' : 'Record a call'}</Button></div>{open && <div className="mt-4 grid gap-3"><label className="flex flex-col gap-1 text-sm font-medium">Outcome<select className="h-10 rounded-lg border border-border bg-background px-3 font-normal" value={outcome} onChange={(event) => setOutcome(event.target.value)}><option value="connected">Connected</option><option value="voicemail">Voicemail</option><option value="no_answer">No answer</option><option value="callback">Callback requested</option><option value="qualified">Qualified opportunity</option></select></label><label className="flex flex-col gap-1 text-sm font-medium">Call notes<textarea autoFocus className="min-h-28 rounded-lg border border-border bg-background px-3 py-2 font-normal" placeholder="What was discussed? What happens next?" value={summary} onChange={(event) => setSummary(event.target.value)} /></label><Button onClick={save} disabled={busy || !summary.trim()}>{busy ? 'Saving…' : 'Save call record'}</Button></div>}{notice && <p className="mt-3 text-sm text-muted-foreground" role="status">{notice}</p>}</section>
}
