'use client'

import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CheckCircle2, Clock3, LifeBuoy, Plus, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { NotificationSoundSettings } from '@/components/notification-sound-settings'
import { armSoundUnlock, playNotificationSound } from '@/lib/notification-sounds'
import { ticketEmbedSnippet, ticketShareLink, ticketStatusGroup } from '@/lib/tickets'

type Company = {
  lead_id: string
  company?: string | null
}

type Ticket = {
  id: string
  company_id: string
  contact_id: string | null
  title: string
  description: string | null
  status: 'open' | 'in_progress' | 'waiting' | 'resolved'
  priority: 'low' | 'normal' | 'high' | 'urgent'
  created_at: string
  updated_at: string
  requester_name?: string | null
  requester_email?: string | null
  category?: string | null
  source?: string | null
  ticket_number?: string | null
  crm_companies?: { name: string } | { name: string }[] | null
}

const STATUSES: Ticket['status'][] = ['open', 'in_progress', 'waiting', 'resolved']
const PRIORITIES: Ticket['priority'][] = ['low', 'normal', 'high', 'urgent']
const statusNames: Record<Ticket['status'], string> = {
  open: 'Open',
  in_progress: 'In progress',
  waiting: 'Waiting',
  resolved: 'Resolved',
}
const priorityTones: Record<Ticket['priority'], string> = {
  low: 'bg-slate-100 text-slate-700 dark:bg-muted dark:text-slate-200',
  normal: 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-200',
  high: 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-200',
  urgent: 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-200',
}

export function SupportWorkspace({
  workspaceId,
  companies,
}: {
  workspaceId: string | null
  companies: Company[]
}) {
  const [tickets, setTickets] = useState<Ticket[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [filter, setFilter] = useState<'active' | 'all'>('active')
  const [form, setForm] = useState({ companyLeadId: '', title: '', description: '', priority: 'normal' as Ticket['priority'] })
  const [copied, setCopied] = useState('')
  const [companySearch, setCompanySearch] = useState('')
  const [lists, setLists] = useState<{ id: string; name: string }[]>([])
  const [listFilter, setListFilter] = useState('')
  const [listLeadIds, setListLeadIds] = useState<Set<string> | null>(null)
  const seenTickets = useRef<Set<string> | null>(null)

  const loadTickets = useCallback(async () => {
    if (!workspaceId) {
      setLoading(false)
      setError('Select a workspace to manage support tickets.')
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/crm/tickets?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Support tickets could not be loaded.')
      const loaded: Ticket[] = body.tickets ?? []
      // New-ticket notification sound (baseline on first load only).
      if (seenTickets.current && loaded.some((ticket) => !seenTickets.current?.has(ticket.id))) {
        playNotificationSound()
      }
      seenTickets.current = new Set(loaded.map((ticket) => ticket.id))
      setTickets(loaded)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Support tickets could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { armSoundUnlock(); void loadTickets() }, [loadTickets])
  // Poll so customer tickets arrive (with sound) without a refresh.
  useEffect(() => {
    const timer = setInterval(() => { void loadTickets() }, 30_000)
    return () => clearInterval(timer)
  }, [loadTickets])

  useEffect(() => {
    if (!workspaceId) return
    fetch(`/api/lists?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      .then((r) => r.json()).then((body) => setLists(body.lists ?? [])).catch(() => setLists([]))
  }, [workspaceId])

  useEffect(() => {
    if (!workspaceId || !listFilter) { setListLeadIds(null); return }
    fetch(`/api/lists/${encodeURIComponent(listFilter)}?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((body) => setListLeadIds(new Set((body.members ?? []).map((m: { lead_id: string }) => m.lead_id))))
      .catch(() => setListLeadIds(null))
  }, [workspaceId, listFilter])

  const visibleCompanies = useMemo(() => companies.filter((company) => {
    if (listLeadIds && !listLeadIds.has(company.lead_id)) return false
    const query = companySearch.trim().toLowerCase()
    return !query || (company.company ?? '').toLowerCase().includes(query)
  }), [companies, companySearch, listLeadIds])

  const visibleTickets = useMemo(() => filter === 'all'
    ? tickets
    : tickets.filter((ticket) => ticket.status !== 'resolved'), [filter, tickets])

  async function createTicket(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workspaceId) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/tickets', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ...form }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Ticket could not be created.')
      setForm({ companyLeadId: '', title: '', description: '', priority: 'normal' })
      setNotice(body.warnings?.length ? body.warnings.join(' ') : 'Ticket created.')
      await loadTickets()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ticket could not be created.')
    } finally {
      setBusy(false)
    }
  }

  async function changeStatus(ticketId: string, status: Ticket['status']) {
    if (!workspaceId) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/tickets', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ticketId, status }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Ticket status could not be updated.')
      setTickets((current) => current.map((ticket) => ticket.id === ticketId ? body.ticket : ticket))
      setNotice(body.warnings?.length ? body.warnings.join(' ') : 'Ticket status updated.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Ticket status could not be updated.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-rose-700 via-orange-600 to-amber-500 p-6 text-white shadow-lg shadow-orange-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-100">Customer care</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Support tickets</h2>
      <p className="mt-2 max-w-2xl text-sm text-orange-50">Track customer issues, set ownership through your workspace team, and keep every status change in the CRM activity timeline.</p>
    </header>

    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}


    {workspaceId && (
      <section className="grid gap-3 rounded-2xl border border-border bg-card p-5">
        <div>
          <h3 className="font-semibold">Share ticketing with your customers</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Send customers the support link, or paste the embed code into your website —
            tickets they create land in this queue and play your notification sound.
          </p>
        </div>
        <NotificationSoundSettings />
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Support link (share anywhere)
          <span className="flex gap-2">
            <input readOnly className="h-10 min-w-0 flex-1 rounded-lg border border-input bg-background px-3 text-sm text-foreground"
              value={typeof window === 'undefined' ? '' : ticketShareLink(window.location.origin, workspaceId)} />
            <Button type="button" variant="outline" onClick={() => {
              void navigator.clipboard?.writeText(ticketShareLink(window.location.origin, workspaceId))
                .then(() => setCopied('link'))
            }}>{copied === 'link' ? 'Copied' : 'Copy link'}</Button>
          </span>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Website embed code
          <span className="flex gap-2">
            <code className="min-w-0 flex-1 overflow-x-auto rounded-lg bg-muted/60 p-3 text-xs">
              {typeof window === 'undefined' ? '' : ticketEmbedSnippet(window.location.origin, workspaceId)}
            </code>
            <Button type="button" variant="outline" onClick={() => {
              void navigator.clipboard?.writeText(ticketEmbedSnippet(window.location.origin, workspaceId))
                .then(() => setCopied('embed'))
            }}>{copied === 'embed' ? 'Copied' : 'Copy code'}</Button>
          </span>
        </label>
      </section>
    )}

    <form onSubmit={createTicket} className="grid gap-3 rounded-2xl border border-border bg-card p-5 md:grid-cols-2">
      <div className="md:col-span-2"><h3 className="font-semibold">Create a ticket</h3><p className="mt-1 text-sm text-muted-foreground">New tickets can trigger enabled follow-up automations.</p></div>
      <div className="flex flex-col gap-2">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Search companies / leads
          <input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            placeholder="Type a company or lead name…" value={companySearch}
            onChange={(event) => setCompanySearch(event.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Prospect list
          <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground"
            value={listFilter} onChange={(event) => setListFilter(event.target.value)}>
            <option value="">All lists</option>
            {lists.map((list) => <option key={list.id} value={list.id}>{list.name}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">
          Company / lead to link ({visibleCompanies.length} shown)
          <select required className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={form.companyLeadId} onChange={(event) => setForm((current) => ({ ...current, companyLeadId: event.target.value }))}>
            <option value="">Choose a saved company or lead</option>
            {visibleCompanies.map((company) => <option key={company.lead_id} value={company.lead_id}>{company.company || 'Unnamed company'}</option>)}
          </select>
        </label>
      </div>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Priority
        <select className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" value={form.priority} onChange={(event) => setForm((current) => ({ ...current, priority: event.target.value as Ticket['priority'] }))}>
          {PRIORITIES.map((priority) => <option key={priority} value={priority}>{priority[0].toUpperCase() + priority.slice(1)}</option>)}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground md:col-span-2">Subject
        <input required maxLength={200} className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground" placeholder="Briefly describe the issue" value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground md:col-span-2">Details
        <textarea maxLength={5000} rows={3} className="rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground" placeholder="Add context, impact, and what has already been tried" value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} />
      </label>
      {companies.length === 0 && <p className="text-xs text-muted-foreground md:col-span-2">Save a prospect to the CRM before opening a support ticket.</p>}
      <div className="md:col-span-2"><Button type="submit" disabled={busy || companies.length === 0}><Plus data-icon="inline-start" />{busy ? 'Saving…' : 'Create ticket'}</Button></div>
    </form>

    <section className="overflow-hidden rounded-2xl border border-border bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div><h3 className="font-semibold">Ticket queue</h3><p className="mt-1 text-xs text-muted-foreground">
              {tickets.filter((ticket) => ticketStatusGroup(ticket.status) === 'open').length} open ·{' '}
              {tickets.filter((ticket) => ticketStatusGroup(ticket.status) === 'pending').length} pending ·{' '}
              {tickets.filter((ticket) => ticketStatusGroup(ticket.status) === 'resolved').length} resolved
            </p></div>
        <div className="flex gap-2">
          <Button size="sm" variant={filter === 'active' ? 'default' : 'outline'} onClick={() => setFilter('active')}>Active</Button>
          <Button size="sm" variant={filter === 'all' ? 'default' : 'outline'} onClick={() => setFilter('all')}>All tickets</Button>
          <Button size="sm" variant="outline" disabled={loading} onClick={() => void loadTickets()} aria-label="Refresh tickets"><RefreshCw className={`size-4 ${loading ? 'animate-spin' : ''}`} /></Button>
        </div>
      </div>
      {loading ? <p className="px-5 py-10 text-center text-sm text-muted-foreground">Loading support queue…</p>
        : visibleTickets.length === 0 ? <div className="px-5 py-12 text-center"><LifeBuoy className="mx-auto size-8 text-muted-foreground/60" /><p className="mt-3 font-medium">No tickets in this view</p><p className="mt-1 text-sm text-muted-foreground">When a customer issue arrives, create a ticket above.</p></div>
          : <div className="divide-y divide-border">{visibleTickets.map((ticket) => {
            const companyRelation = Array.isArray(ticket.crm_companies) ? ticket.crm_companies[0] : ticket.crm_companies
            return <article key={ticket.id} className="grid gap-3 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-center">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">{ticket.ticket_number && <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-bold text-orange-900 dark:bg-orange-950 dark:text-orange-100">{ticket.ticket_number}</span>}<h4 className="font-medium">{ticket.title}</h4><span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${priorityTones[ticket.priority]}`}>{ticket.priority}</span></div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {ticket.requester_name
                    ? `${ticket.requester_name}${ticket.requester_email ? ` (${ticket.requester_email})` : ''}${ticket.category ? ` · ${ticket.category}` : ''}${ticket.source ? ` · via ${ticket.source.replace('_', ' ')}` : ''}`
                    : companyRelation?.name ?? companies.find((company) => company.lead_id === ticket.company_id)?.company ?? 'Company'}
                  {' · Updated '}{new Date(ticket.updated_at).toLocaleString()}
                </p>
                {ticket.description && <p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{ticket.description}</p>}
              </div>
              <div className="flex items-center gap-2">
                {ticket.status === 'resolved' ? <CheckCircle2 className="size-4 text-emerald-600" /> : <Clock3 className="size-4 text-muted-foreground" />}
                <label className="sr-only" htmlFor={`ticket-status-${ticket.id}`}>Ticket status</label>
                <select id={`ticket-status-${ticket.id}`} disabled={busy} className="h-9 rounded-lg border border-input bg-background px-2 text-xs" value={ticket.status} onChange={(event) => void changeStatus(ticket.id, event.target.value as Ticket['status'])}>
                  {STATUSES.map((status) => <option key={status} value={status}>{statusNames[status]}</option>)}
                </select>
              </div>
            </article>
          })}</div>}
    </section>
  </div>
}
