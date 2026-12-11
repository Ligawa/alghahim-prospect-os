'use client'

import { type FormEvent, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Plus, Play, Pause, BarChart3, Mail, Users, Send } from 'lucide-react'
import { OutreachOutcomeSummary } from '@/components/outreach-outcome-form'

type Campaign = { id: string; name: string; status: string; displayStatus?: string; linkedSequence?: { id: string; status: string; enrolled: number; sent: number } | null; channel?: 'email' | 'sms'; description: string | null; campaign_steps?: { id: string; step_order: number; delay_days: number; subject: string; body: string }[]; campaign_enrollments?: { id: string; lead_id: string; status: string; current_step: number; next_send_at: string | null }[] }

type Props = { workspaceId?: string | null; onError: (message: string) => void; onNotice: (message: string) => void }

export function CampaignWorkspace({ workspaceId, onError, onNotice }: Props) {
  const [campaigns, setCampaigns] = useState<Campaign[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [sendingId, setSendingId] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [form, setForm] = useState({ channel: 'email' as 'email' | 'sms', name: '', description: '', subject: '', body: '', delayDays: '0' })

  async function load() {
    setLoading(true)
    try {
      const response = await fetch('/api/campaigns', { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Campaigns unavailable.')
      setCampaigns(body.campaigns ?? [])
    } catch (error) { onError(error instanceof Error ? error.message : 'Campaigns unavailable.') } finally { setLoading(false) }
  }
  useEffect(() => { void load() }, [])

  async function createCampaign(event: FormEvent) {
    event.preventDefault()
    const isSms = form.channel === 'sms'
    if (!workspaceId || !form.name.trim() || (!isSms && !form.subject.trim()) || !form.body.trim()) return onError(isSms ? 'Workspace, campaign name, and message text are required.' : 'Workspace, campaign name, subject, and email body are required.')
    if (isSms && form.body.length > 459) return onError('SMS messages must be 459 characters or fewer.')
    setSaving(true)
    try {
      const response = await fetch('/api/campaigns', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, channel: form.channel, name: form.name, description: form.description, steps: [{ subject: form.subject, body: form.body, delayDays: Number(form.delayDays) || 0 }] }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Unable to create campaign.')
      setForm({ channel: 'email' as 'email' | 'sms', name: '', description: '', subject: '', body: '', delayDays: '0' }); setShowCreate(false); onNotice('Campaign created as a draft. Activate it when ready.'); await load()
    } catch (error) { onError(error instanceof Error ? error.message : 'Unable to create campaign.') } finally { setSaving(false) }
  }

  async function sendNow(id: string) {
    setSendingId(id)
    try { const response = await fetch('/api/campaigns/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ campaignId: id }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Unable to send campaign.'); onNotice(body.processed === 0 ? 'Nothing is due to send right now.' : `Sent ${body.sent} of ${body.processed} due messages.`); await load() } catch (error) { onError(error instanceof Error ? error.message : 'Unable to send campaign.') } finally { setSendingId(null) }
  }

  async function setStatus(id: string, status: string) {
    try { const response = await fetch('/api/campaigns', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, status }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Unable to update campaign.'); onNotice(`Campaign ${status}.`); await load() } catch (error) { onError(error instanceof Error ? error.message : 'Unable to update campaign.') }
  }

  return <section className="space-y-6">
    <div className="flex flex-wrap items-end justify-between gap-4"><div><p className="font-mono text-[10px] uppercase tracking-[0.2em] text-primary">Outbound engine</p><h1 className="mt-2 text-3xl font-semibold tracking-tight">Campaigns</h1><p className="mt-2 max-w-2xl text-sm text-muted-foreground">Build controlled follow-up sequences, activate them when reviewed, and measure outcomes.</p></div><Button onClick={() => setShowCreate((value) => !value)}><Plus className="mr-2 size-4" />New campaign</Button></div>
    {showCreate && <form onSubmit={createCampaign} className="grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm md:grid-cols-2"><div className="space-y-3"><input aria-label="Campaign name" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder="Campaign name" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /><textarea aria-label="Campaign description" className="min-h-24 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder="Who is this sequence for?" value={form.description} onChange={(event) => setForm({ ...form, description: event.target.value })} /></div><div className="space-y-3"><div role="radiogroup" aria-label="Channel" className="inline-flex rounded-xl border border-border bg-background p-1 text-sm">{(['email', 'sms'] as const).map((channel) => <button key={channel} type="button" role="radio" aria-checked={form.channel === channel} onClick={() => setForm({ ...form, channel })} className={`rounded-lg px-3 py-1.5 font-medium transition-colors ${form.channel === channel ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}>{channel === 'email' ? 'Email' : 'SMS (Kenya)'}</button>)}</div>{form.channel === 'email' && <input aria-label="Email subject" className="w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder="Email subject" value={form.subject} onChange={(event) => setForm({ ...form, subject: event.target.value })} />}<textarea aria-label={form.channel === 'sms' ? 'SMS message' : 'Email body'} maxLength={form.channel === 'sms' ? 459 : undefined} className="min-h-24 w-full rounded-xl border border-border bg-background px-3 py-2 text-sm" placeholder={form.channel === 'sms' ? 'Write the SMS. "Reply STOP to opt out." is added automatically.' : 'Write the first follow-up email'} value={form.body} onChange={(event) => setForm({ ...form, body: event.target.value })} /><div className="flex items-center gap-3"><label className="text-xs text-muted-foreground">Delay before send</label><input aria-label="Delay days" type="number" min="0" className="w-24 rounded-xl border border-border bg-background px-3 py-2 text-sm" value={form.delayDays} onChange={(event) => setForm({ ...form, delayDays: event.target.value })} /><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save draft'}</Button></div></div></form>}
    {loading ? <div className="rounded-2xl border border-border bg-card p-8 text-sm text-muted-foreground">Loading campaigns…</div> : campaigns.length === 0 ? <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><Mail className="mx-auto size-8 text-muted-foreground" /><h2 className="mt-3 font-semibold">No campaigns yet</h2><p className="mt-1 text-sm text-muted-foreground">Create your first reviewed sequence instead of sending one-off emails.</p></div> : <div className="grid gap-4 lg:grid-cols-2">{campaigns.map((campaign) => { const sent = campaign.linkedSequence ? campaign.linkedSequence.sent : campaign.campaign_enrollments?.filter((item) => item.status !== 'active').length ?? 0; const enrolledCount = campaign.linkedSequence ? campaign.linkedSequence.enrolled : campaign.campaign_enrollments?.length ?? 0; const displayStatus = campaign.displayStatus ?? campaign.status; return <article key={campaign.id} className="rounded-2xl border border-border bg-card p-5 shadow-sm"><div className="flex items-start justify-between gap-3"><div><h2 className="font-semibold">{campaign.name}</h2><p className="mt-1 text-sm text-muted-foreground">{campaign.description || 'No description'}</p></div><div className="flex shrink-0 items-center gap-1.5"><span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium uppercase text-primary">{campaign.channel === 'sms' ? 'SMS' : 'Email'}</span><span className="rounded-full bg-muted px-2.5 py-1 text-xs capitalize">{displayStatus}</span>{campaign.linkedSequence && <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary">Sequence — managed in Sequences</span>}</div></div>{campaign.campaign_enrollments && campaign.campaign_enrollments.length > 0 && <div className="mt-4 space-y-2"><p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Engagement workflow</p>{campaign.campaign_enrollments.slice(0, 10).map((enrollment) => <div key={enrollment.id} className="rounded-xl border border-border bg-background/60 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><p className="text-xs font-medium">Prospect {enrollment.lead_id.slice(0, 8)}</p><p className="text-xs text-muted-foreground">{enrollment.status} · step {enrollment.current_step + 1}{enrollment.next_send_at ? ` · next send ${new Date(enrollment.next_send_at).toLocaleDateString()}` : ''}</p></div><OutreachOutcomeSummary leadId={enrollment.lead_id} channel={campaign.channel === 'sms' ? 'sms' : 'email'} onNotice={onNotice} onError={onError} /></div></div>)}</div>}<div className="mt-5 grid grid-cols-3 gap-2 text-center"><div className="rounded-xl bg-muted/60 p-3"><Mail className="mx-auto size-4 text-primary" /><p className="mt-1 text-lg font-semibold">{campaign.campaign_steps?.length ?? 0}</p><p className="text-[11px] text-muted-foreground">Steps</p></div><div className="rounded-xl bg-muted/60 p-3"><Users className="mx-auto size-4 text-primary" /><p className="mt-1 text-lg font-semibold">{enrolledCount}</p><p className="text-[11px] text-muted-foreground">Enrolled</p></div><div className="rounded-xl bg-muted/60 p-3"><BarChart3 className="mx-auto size-4 text-primary" /><p className="mt-1 text-lg font-semibold">{sent}</p><p className="text-[11px] text-muted-foreground">{campaign.linkedSequence ? 'Sent' : 'Progressed'}</p></div></div><div className="mt-5 flex flex-wrap gap-2">{!campaign.linkedSequence && campaign.status === 'active' && <Button size="sm" disabled={sendingId === campaign.id} onClick={() => sendNow(campaign.id)}><Send className="mr-2 size-4" />{sendingId === campaign.id ? 'Sending…' : 'Send now'}</Button>}{campaign.linkedSequence ? <p className="text-xs text-muted-foreground">This is the sequence of the same name — enrol, pause and send from Sequences so both views stay in step.</p> : campaign.status === 'active' ? <Button variant="outline" size="sm" onClick={() => setStatus(campaign.id, 'paused')}><Pause className="mr-2 size-4" />Pause</Button> : campaign.status !== 'archived' && <Button size="sm" onClick={() => setStatus(campaign.id, 'active')}><Play className="mr-2 size-4" />Activate</Button>}{campaign.status !== 'archived' && <Button variant="ghost" size="sm" onClick={() => setStatus(campaign.id, 'archived')}>Archive</Button>}</div></article>})}</div>}
  </section>
}
