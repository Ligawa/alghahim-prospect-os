'use client'

import { useEffect, useMemo, useState } from 'react'
import { Building2, CalendarClock, Check, CircleDollarSign, LayoutGrid, List, Plus, Search, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { CopyEmail } from '@/components/copy-email'
import type { LeadScoreBreakdown } from '@/lib/lead-score'
import { formatMoney } from '@/lib/currency'

/** The lead-score breakdown, as returned by /api/lead-scores: every part, earned or not, so the number is never unexplained. */
function ScoreBreakdown({ breakdown }: { breakdown: LeadScoreBreakdown }) {
  return <details className="mt-1 text-xs text-muted-foreground">
    <summary className="cursor-pointer hover:text-foreground">Why this score</summary>
    <ul className="mt-1 space-y-0.5">
      {breakdown.map((part) => <li key={part.label} className={part.earned ? '' : 'opacity-60'}>{part.earned ? `+${part.points}` : '0'} · {part.label}</li>)}
    </ul>
  </details>
}

type Contact = {
  /** saved_leads row id — contact_enrichment.lead_id references this. */
  id: string
  lead_id: string
  company?: string | null
  industry?: string | null
  location?: string | null
  website?: string | null
  phone?: string | null
  emails?: string[] | null
  status?: string | null
  notes?: string | null
}

type Deal = {
  lead_id: string
  stage: string
  deal_value: number | null
  probability: number | null
  next_action: string | null
  next_action_at: string | null
  updated_at: string
}

type Stage = { id: string; label: string; tone: string }

// Stage tones stay categorical/distinct in both themes, not brand orange.
const stages: Stage[] = [
  { id: 'new', label: 'New', tone: 'bg-slate-400' },
  { id: 'contacted', label: 'Contacted', tone: 'bg-sky-500' },
  { id: 'qualified', label: 'Qualified', tone: 'bg-orange-500' },
  { id: 'proposal', label: 'Proposal', tone: 'bg-purple-500' },
  { id: 'negotiation', label: 'Negotiation', tone: 'bg-amber-500' },
  { id: 'won', label: 'Won', tone: 'bg-emerald-500' },
  { id: 'lost', label: 'Lost', tone: 'bg-rose-500' },
]

type RecordRow = { contact: Contact; deal: Deal | null }



function initials(name: string) {
  return name.split(/\s+/).slice(0, 2).map((part) => part[0] ?? '').join('').toUpperCase()
}

function stageFor(id: string) {
  return stages.find((stage) => stage.id === id) ?? stages[0]
}

export function CrmWorkspace({
  workspaceId,
  contacts,
  personContacts = [],
  deals,
  onRefresh,
  onDiscover,
  onOpenProspect,
  view = 'pipeline',
  initialLayout = 'board',
  loading = false,
  currencyCode = 'KES',
}: {
  workspaceId: string
  contacts: Contact[]
  /** Stored person contacts; lead_id is the saved_leads row id. */
  personContacts?: { lead_id: string; contact_name: string | null }[]
  deals: Deal[]
  onRefresh: () => Promise<void>
  onDiscover: () => void
  onOpenProspect: (leadId: string) => void
  view?: 'companies' | 'pipeline'
  initialLayout?: 'board' | 'table'
  loading?: boolean
  /** Workspace display currency; values are not FX-converted. */
  currencyCode?: string
}) {
  const currency = (value: number) => formatMoney(value, currencyCode)
  const [query, setQuery] = useState('')
  const [stageFilter, setStageFilter] = useState('all')
  const [layout, setLayout] = useState<'board' | 'table'>(initialLayout)
  const [scores, setScores] = useState<Map<string, { score: number; breakdown: LeadScoreBreakdown }>>(new Map())
  const [dealOverrides, setDealOverrides] = useState<Map<string, Deal>>(new Map())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const outcomeById = useMemo(() => new Map([
    ...deals.map((deal) => [deal.lead_id, deal] as const),
    ...dealOverrides,
  ]), [dealOverrides, deals])
  // Primary named contact per saved lead, for the board cards.
  const contactNameByLead = useMemo(() => new Map(
    personContacts.filter((contact) => contact.contact_name?.trim()).map((contact) => [contact.lead_id, (contact.contact_name as string).trim()] as const),
  ), [personContacts])
  useEffect(() => {
    setDealOverrides((current) => new Map([...current].filter(([leadId, override]) => {
      const persisted = deals.find((deal) => deal.lead_id === leadId)
      return !persisted || persisted.updated_at < override.updated_at
    })))
  }, [deals])
  // Lead scores are computed live (plan §3.3) from facts the system already
  // holds — email, website, named contact, phone, sequence engagement —
  // and shown on the board cards and table, with the breakdown available
  // from /api/lead-scores. The breakdown is kept (not just the number) so
  // the score is never unexplained.
  useEffect(() => {
    if (view !== 'pipeline' || !workspaceId) return
    let cancelled = false
    fetch(`/api/lead-scores?workspaceId=${encodeURIComponent(workspaceId)}&limit=500`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json()
        if (!response.ok || cancelled) return
        setScores(new Map((body.scores ?? []).map((row: { leadId: string; score: number; breakdown: LeadScoreBreakdown }) => [row.leadId, { score: row.score, breakdown: row.breakdown ?? [] }])))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [view, workspaceId])
  const records = useMemo<RecordRow[]>(() => contacts.map((contact) => ({
    contact,
    deal: outcomeById.get(contact.lead_id) ?? null,
  })), [contacts, outcomeById])
  const filtered = useMemo(() => records.filter(({ contact, deal }) => {
    const matchesText = `${contact.company ?? ''} ${contact.industry ?? ''} ${contact.location ?? ''}`.toLowerCase().includes(query.toLowerCase())
    return matchesText && (stageFilter === 'all' || (deal?.stage ?? 'new') === stageFilter)
  }), [records, query, stageFilter])
  const activeDeals = records.filter(({ deal }) => !['won', 'lost'].includes(deal?.stage ?? 'new'))
  const pipelineValue = activeDeals.reduce((sum, { deal }) => sum + Number(deal?.deal_value ?? 0), 0)
  const dueCount = records.filter(({ deal }) => deal?.next_action_at && new Date(deal.next_action_at) <= new Date() && !['won', 'lost'].includes(deal.stage)).length
  const wonCount = records.filter(({ deal }) => deal?.stage === 'won').length

  async function saveRecord(record: RecordRow, patch: Partial<Pick<Deal, 'stage' | 'deal_value' | 'probability' | 'next_action' | 'next_action_at'>>) {
    const current = record.deal
    const updated = {
      stage: patch.stage ?? current?.stage ?? 'new',
      // A null value means "no value set" — it is preserved, never 0 in the workspace currency.
      dealValue: patch.deal_value ?? current?.deal_value ?? null,
      probability: patch.probability ?? current?.probability ?? null,
      nextAction: patch.next_action === undefined ? current?.next_action ?? null : patch.next_action,
      nextActionAt: patch.next_action_at === undefined ? current?.next_action_at ?? null : patch.next_action_at,
    }
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/pipeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, leadId: record.contact.lead_id, ...updated }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Unable to update this deal.')
      if (!body.outcome || body.outcome.stage !== updated.stage) {
        throw new Error('The server did not confirm the requested pipeline stage.')
      }
      setDealOverrides((currentOverrides) => new Map(currentOverrides).set(record.contact.lead_id, body.outcome))
      setNotice(`Deal moved to ${stageFor(updated.stage).label}.`)
      window.dispatchEvent(new Event('crm-dashboard-refresh'))
      await onRefresh()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Unable to update this deal.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-6">
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.14em] text-primary">Customer relationship management</p>
        <h2 className="mt-2 text-3xl font-semibold tracking-tight">{view === 'pipeline' ? 'Deals & pipeline' : 'Companies'}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{view === 'pipeline' ? 'Track deal stages, revenue, and the next step for every opportunity.' : 'Manage saved business records, company details, and their history.'}</p>
      </div>
      <Button onClick={onDiscover}><Plus data-icon="inline-start" />Add prospects</Button>
    </div>
    {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{notice}</p>}

    <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="CRM summary">
      <Metric icon={CircleDollarSign} label="Open pipeline" value={currency(pipelineValue)} detail="Across active deals" />
      <Metric icon={Building2} label="Active deals" value={String(activeDeals.length)} detail="In your pipeline" />
      <Metric icon={CalendarClock} label="Follow-ups due" value={String(dueCount)} detail="Due now or overdue" />
      <Metric icon={Check} label="Closed won" value={String(wonCount)} detail="Contacts won" />
    </section>

    <section className="overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex flex-col gap-3 border-b border-border p-4 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h3 className="font-semibold">Sales pipeline</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{filtered.length === contacts.length ? `${contacts.length} saved ${contacts.length === 1 ? 'contact' : 'contacts'}` : `${filtered.length} of ${contacts.length} saved contacts`}</p>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row">
          <label className="relative min-w-0 sm:w-64">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input aria-label="Search contacts" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search contacts..." className="h-9 w-full rounded-md border border-input bg-background pl-9 pr-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
          </label>
          <label className="sr-only" htmlFor="crm-stage-filter">Filter by stage</label>
          <select id="crm-stage-filter" value={stageFilter} onChange={(event) => setStageFilter(event.target.value)} className="h-9 rounded-md border border-input bg-background px-3 text-sm">
            <option value="all">All stages</option>
            {stages.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
          <div className="flex rounded-md border border-border p-0.5" aria-label="Pipeline layout">
            <button type="button" onClick={() => setLayout('board')} aria-label="Board view" aria-pressed={layout === 'board'} className={`rounded px-2.5 ${layout === 'board' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}><LayoutGrid className="size-4" /></button>
            <button type="button" onClick={() => setLayout('table')} aria-label="Table view" aria-pressed={layout === 'table'} className={`rounded px-2.5 ${layout === 'table' ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground'}`}><List className="size-4" /></button>
          </div>
        </div>
      </div>

      {loading && contacts.length === 0 ? <div className="space-y-3 px-5 py-8" aria-label="Loading CRM"><p className="text-sm text-muted-foreground">Loading your pipeline…</p><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((index) => <div key={index} className="h-20 animate-pulse rounded-lg bg-muted" />)}</div></div> : contacts.length === 0 ? <div className="mx-auto max-w-lg px-6 py-16 text-center">
        <div className="mx-auto flex size-12 items-center justify-center rounded-full bg-muted text-muted-foreground"><Users className="size-5" /></div>
        <h3 className="mt-4 font-semibold">Your CRM starts with a contact</h3>
        <p className="mt-1 text-sm leading-6 text-muted-foreground">Save a prospect to add it to your pipeline. Then track its deal stage, value, next action, and full activity history here.</p>
        <Button className="mt-5" onClick={onDiscover}><Plus data-icon="inline-start" />Find prospects</Button>
      </div> : filtered.length === 0 ? <p className="px-5 py-12 text-center text-sm text-muted-foreground">No contacts match your search and stage filters.</p> : layout === 'board' ? <div className="flex gap-3 overflow-x-auto p-4 pb-5">
        {stages.filter((item) => stageFilter === 'all' || item.id === stageFilter).map((item) => {
          const stageRecords = filtered.filter(({ deal }) => (deal?.stage ?? 'new') === item.id)
          const total = stageRecords.reduce((sum, { deal }) => sum + Number(deal?.deal_value ?? 0), 0)
          const hasValue = stageRecords.some(({ deal }) => deal?.deal_value !== null && deal?.deal_value !== undefined)
          return <section key={item.id} className="w-[258px] shrink-0 rounded-lg bg-muted/45 p-2.5" aria-label={`${item.label} stage`}>
            <div className="mb-2 flex items-center justify-between px-1 py-1">
              <div className="flex items-center gap-2"><span className={`size-2 rounded-full ${item.tone}`} /><h4 className="text-sm font-semibold">{item.label}</h4><span className="rounded-full bg-background px-1.5 py-0.5 text-[11px] text-muted-foreground">{stageRecords.length}</span></div>
              <span className="text-[11px] text-muted-foreground">{hasValue ? currency(total) : 'No value set'}</span>
            </div>
            <div className="space-y-2">
              {stageRecords.map((record) => <article key={record.contact.lead_id} className="rounded-md border border-border/80 bg-card p-3 shadow-sm">
                <button type="button" onClick={() => onOpenProspect(record.contact.lead_id)} className="w-full text-left">
                  <p className="line-clamp-2 text-sm font-medium hover:text-primary">{record.contact.company ?? 'Unnamed contact'}</p>
                  <p className="mt-1 truncate text-xs text-muted-foreground">{record.contact.industry ?? 'Business'}{record.contact.location ? ` · ${record.contact.location}` : ''}</p>
                  {contactNameByLead.get(record.contact.id) && <p className="mt-1 truncate text-xs text-muted-foreground">Contact: <span className="font-medium text-foreground">{contactNameByLead.get(record.contact.id)}</span></p>}
                  {scores.has(record.contact.lead_id) && <div className="mt-1 text-xs text-muted-foreground">Lead score: <span className="font-medium text-foreground">{scores.get(record.contact.lead_id)?.score}/100</span><ScoreBreakdown breakdown={scores.get(record.contact.lead_id)?.breakdown ?? []} /></div>}
                </button>
                {record.contact.emails?.length ? <CopyEmail email={record.contact.emails[0]} className="mt-1.5" /> : <p className="mt-1.5 text-xs text-muted-foreground">No email listed</p>}
                <div className="mt-3 flex items-center justify-between border-t border-border pt-2.5">
                  <span className="text-xs font-semibold">{record.deal?.deal_value === null || record.deal?.deal_value === undefined ? 'No value set' : `${currency(Number(record.deal.deal_value))}${record.deal.probability !== null && record.deal.probability !== undefined ? ` · ${record.deal.probability}%` : ''}`}</span>
                  <select value={record.deal?.stage ?? 'new'} aria-label={`Move ${record.contact.company ?? 'contact'} to stage`} disabled={busy} onChange={(event) => void saveRecord(record, { stage: event.target.value })} className="max-w-28 rounded border-0 bg-transparent py-1 pl-1 pr-5 text-[11px] text-muted-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {stages.map((option) => <option key={option.id} value={option.id}>{option.label}</option>)}
                  </select>
                </div>
              </article>)}
              {stageRecords.length === 0 && <p className="rounded-md border border-dashed border-border px-3 py-5 text-center text-xs text-muted-foreground">No deals here</p>}
            </div>
          </section>
        })}
      </div> : <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm">
          <thead className="bg-muted/40 text-xs font-medium text-muted-foreground"><tr><th className="px-4 py-3">Contact</th><th className="px-4 py-3">Email</th><th className="px-4 py-3">Stage</th><th className="px-4 py-3 text-right">Deal value</th><th className="px-4 py-3 text-right">Probability</th><th className="px-4 py-3 text-right">Lead score</th><th className="px-4 py-3">Next action</th><th className="px-4 py-3">Updated</th><th className="px-4 py-3" /></tr></thead>
          <tbody className="divide-y divide-border">
            {filtered.map((record) => <tr key={record.contact.lead_id} className="hover:bg-muted/30">
              <td className="px-4 py-3"><button type="button" onClick={() => onOpenProspect(record.contact.lead_id)} className="flex items-center gap-3 text-left"><span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-semibold text-secondary-foreground">{initials(record.contact.company ?? 'B')}</span><span><span className="block font-medium">{record.contact.company ?? 'Unnamed contact'}</span><span className="block text-xs text-muted-foreground">{record.contact.industry ?? 'Business'}</span></span></button></td>
              <td className="px-4 py-3">{record.contact.emails?.length ? <CopyEmail email={record.contact.emails[0]} /> : <span className="text-xs text-muted-foreground">No email listed</span>}</td>
              <td className="px-4 py-3"><span className="inline-flex items-center gap-1.5 text-xs"><span className={`size-1.5 rounded-full ${stageFor(record.deal?.stage ?? 'new').tone}`} />{stageFor(record.deal?.stage ?? 'new').label}</span></td>
              <td className="px-4 py-3 text-right font-medium">{record.deal?.deal_value === null || record.deal?.deal_value === undefined ? 'No value set' : currency(Number(record.deal.deal_value))}</td>
              <td className="px-4 py-3 text-right">{record.deal?.probability === null || record.deal?.probability === undefined ? '—' : `${record.deal.probability}%`}</td>
              <td className="px-4 py-3 text-right">{scores.has(record.contact.lead_id) ? <><span className="font-medium">{scores.get(record.contact.lead_id)?.score}/100</span><ScoreBreakdown breakdown={scores.get(record.contact.lead_id)?.breakdown ?? []} /></> : '—'}</td>
              <td className="px-4 py-3"><span className="block max-w-48 truncate">{record.deal?.next_action || 'No next action'}</span>{record.deal?.next_action_at && <span className="text-xs text-muted-foreground">{new Date(record.deal.next_action_at).toLocaleDateString()}</span>}</td>
              <td className="px-4 py-3 text-xs text-muted-foreground">{record.deal?.updated_at ? new Date(record.deal.updated_at).toLocaleDateString() : '—'}</td>
              <td className="px-4 py-3"><button type="button" onClick={() => onOpenProspect(record.contact.lead_id)} className="text-xs font-medium text-primary hover:underline">Open prospect</button></td>
            </tr>)}
          </tbody>
        </table>
      </div>}
    </section>

  </div>
}

function Metric({ icon: Icon, label, value, detail }: { icon: typeof Users; label: string; value: string; detail: string }) {
  return <article className="rounded-lg border border-border bg-card p-4">
    <div className="flex items-center justify-between gap-2"><p className="text-sm text-muted-foreground">{label}</p><Icon className="size-4 text-muted-foreground" /></div>
    <p className="mt-3 text-2xl font-semibold tracking-tight">{value}</p>
    <p className="mt-0.5 text-xs text-muted-foreground">{detail}</p>
  </article>
}
