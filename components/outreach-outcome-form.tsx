'use client'

import { FormEvent, useState } from 'react'
import { Button } from '@/components/ui/button'

const outcomes = ['No response', 'Interested', 'Meeting booked', 'Not interested', 'Wrong contact', 'Do not contact']

export function OutreachOutcomeForm({ leadId, channel, onNotice, onError }: { leadId: string; channel: 'email' | 'sms'; onNotice: (message: string) => void; onError: (message: string) => void }) {
  const [open, setOpen] = useState(false)
  const [outcome, setOutcome] = useState('')
  const [nextAction, setNextAction] = useState('')
  const [dueAt, setDueAt] = useState('')
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!outcome) return onError('Select an engagement outcome before saving.')
    setSaving(true)
    try {
      const response = await fetch('/api/activities', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, eventType: 'outreach_outcome', details: { channel, outcome, next_action: nextAction.trim() || null, next_action_due_at: dueAt ? new Date(`${dueAt}T09:00:00`).toISOString() : null, notes: notes.trim() || null } }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Unable to record outreach outcome.')
      setOpen(false); setOutcome(''); setNextAction(''); setDueAt(''); setNotes(''); onNotice('Outreach outcome and next action recorded.')
      window.dispatchEvent(new CustomEvent('prospect-activity-recorded', { detail: { leadId } }))
    } catch (error) { onError(error instanceof Error ? error.message : 'Unable to record outreach outcome.') } finally { setSaving(false) }
  }

  if (!open) return <Button type="button" size="sm" variant="outline" onClick={() => setOpen(true)}>Log outcome</Button>
  return <form onSubmit={save} className="mt-3 space-y-3 rounded-xl border border-primary/20 bg-primary/5 p-3">
    <div className="grid gap-3 sm:grid-cols-2">
      <label className="text-xs font-medium">Engagement outcome<select value={outcome} onChange={(event) => setOutcome(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm"><option value="">Select outcome</option>{outcomes.map((item) => <option key={item}>{item}</option>)}</select></label>
      <label className="text-xs font-medium">Next action<input value={nextAction} onChange={(event) => setNextAction(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm" placeholder="Call back, send proposal..." /></label>
      <label className="text-xs font-medium">Next action date<input type="date" value={dueAt} onChange={(event) => setDueAt(event.target.value)} className="mt-1 h-9 w-full rounded-md border border-border bg-background px-2 text-sm" /></label>
      <label className="text-xs font-medium sm:col-span-2">Work notes<textarea value={notes} onChange={(event) => setNotes(event.target.value)} className="mt-1 min-h-16 w-full rounded-md border border-border bg-background px-2 py-2 text-sm" placeholder="What happened and what should the team know?" /></label>
    </div>
    <div className="flex justify-end gap-2"><Button type="button" size="sm" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" size="sm" disabled={saving}>{saving ? 'Saving...' : 'Save outcome'}</Button></div>
  </form>
}

export function OutreachOutcomeSummary({ leadId, channel, onNotice, onError }: { leadId: string; channel: 'email' | 'sms'; onNotice: (message: string) => void; onError: (message: string) => void }) {
  return <OutreachOutcomeForm leadId={leadId} channel={channel} onNotice={onNotice} onError={onError} />
}
