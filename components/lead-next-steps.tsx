'use client'

import { useEffect, useState, type FormEvent } from 'react'
import { X, Sparkles, CalendarClock, Mail, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isPlaceholderEmail } from '@/lib/email-utils'
import { ActivityTimeline } from '@/components/activity-timeline'
import { CallRecordForm } from '@/components/call-record-form'
import { DecisionMakerLookup } from '@/components/decision-maker-lookup'

type Lead = { id: string; company: string; industry: string | null; location: string | null; website: string | null; emails?: string[] | null }
type Props = { lead: Lead; reason: string; onReason: (value: string) => void; dueAt: string; onDueAt: (value: string) => void; onDraft: () => void; onTask: () => void; draftBusy: boolean; draftStatus?: string; taskBusy: boolean; onClose: () => void }

export function LeadNextSteps({ lead, reason, onReason, dueAt, onDueAt, onDraft, onTask, draftBusy, draftStatus, taskBusy, onClose }: Props) {
  const [emails, setEmails] = useState<string[]>(lead.emails?.filter((value): value is string => typeof value === 'string' && value.includes('@')) ?? [])
  const [email, setEmail] = useState('')
  const [emailBusy, setEmailBusy] = useState(false)
  const [emailNotice, setEmailNotice] = useState('')

  useEffect(() => {
    setEmails(lead.emails?.filter((value): value is string => typeof value === 'string' && value.includes('@')) ?? [])
  }, [lead.id, lead.emails])

  async function updateEmails(nextEmails: string[]) {
    setEmailBusy(true)
    try {
      const response = await fetch('/api/prospects/save', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: lead.id, emails: nextEmails }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error)
      setEmails(body.emails ?? [])
      return true
    } catch (error) {
      setEmailNotice(error instanceof Error ? error.message : 'Unable to update business email.')
      return false
    } finally {
      setEmailBusy(false)
    }
  }

  async function saveEmail(event: FormEvent) {
    event.preventDefault()
    const value = email.trim().toLowerCase()
    if (!/^\S+@\S+\.\S+$/.test(value) || emails.includes(value)) return
    const saved = await updateEmails([...emails, value])
    if (saved) {
      setEmail('')
      setEmailNotice('Business email saved.')
    }
  }

  return <div>
    <CallRecordForm leadId={lead.id} />
    <section className="mb-6 rounded-2xl border border-primary/25 bg-primary/5 p-5">
      <div className="flex items-start justify-between gap-4">
        <div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Next steps</p><h2 className="mt-2 text-xl font-semibold">Turn {lead.company} into an actionable opportunity.</h2><p className="mt-1 text-sm text-muted-foreground">The lead is saved. Draft outreach or schedule the next follow-up.</p></div>
        <button onClick={onClose} className="rounded-lg p-2 text-muted-foreground hover:bg-muted" aria-label="Close next steps"><X className="size-4" /></button>
      </div>
      <DecisionMakerLookup lead={lead} />
      <div className="mt-5 rounded-xl border border-border bg-background p-4">
        <div className="flex items-center gap-2"><Mail className="size-4 text-primary" /><h3 className="font-semibold">Business email addresses</h3></div>
        <p className="mt-1 text-sm text-muted-foreground">Add a verified recipient manually for AI outreach.</p>
        <div className="mt-3 flex flex-wrap gap-2">{emails.map((item) => <span key={item} className="inline-flex items-center gap-2 rounded-full border border-border px-3 py-1 text-sm">{item}{isPlaceholderEmail(item) ? <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">Needs verification</span> : null}<button type="button" onClick={() => void updateEmails(emails.filter((entry) => entry !== item))} disabled={emailBusy} aria-label={`Remove ${item}`}><Trash2 className="size-3.5" /></button></span>)}</div>
        <form onSubmit={saveEmail} className="mt-3 flex gap-2"><input type="email" value={email} onChange={(event) => setEmail(event.target.value)} placeholder="contact@business.com" className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm" /><Button type="submit" disabled={emailBusy || !email.trim()}><Plus className="size-4" /> Add email</Button></form>
        {emailNotice && <p className="mt-2 text-xs text-muted-foreground">{emailNotice}</p>}
      </div>
      <div className="mt-5 grid gap-4 lg:grid-cols-[1fr_auto]">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Why might this business need your service?<textarea className="min-h-20 rounded-xl border border-border bg-background px-3 py-2 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={reason} onChange={(event) => onReason(event.target.value)} /></label>
        <div className="flex flex-col gap-2 lg:min-w-52"><Button onClick={onDraft} disabled={draftBusy || !reason.trim() || !emails.length}>{draftBusy ? (draftStatus || 'Drafting…') : <><Sparkles className="size-4" /> Draft email</>}</Button><label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Follow-up date<input type="datetime-local" className="h-10 rounded-xl border border-border bg-background px-3 text-sm text-foreground" value={dueAt} onChange={(event) => onDueAt(event.target.value)} /></label><Button variant="outline" onClick={onTask} disabled={taskBusy}>{taskBusy ? 'Scheduling…' : <><CalendarClock className="size-4" /> Schedule follow-up</>}</Button></div>
      </div>
    </section>
    <ActivityTimeline leadId={lead.id} />
  </div>
}
