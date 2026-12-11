'use client'

import { useCallback, useEffect, useState } from 'react'
import { ArchiveRestore, CopyCheck, Loader2, Merge, TriangleAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Record_ = {
  leadId: string
  company: string | null
  industry: string | null
  location: string | null
  website: string | null
  phone: string | null
  emails: string[]
  contactName: string | null
  contactEmail: string | null
  source: string | null
  stage: string | null
  createdAt: string | null
  updatedAt: string | null
  archivedAt: string | null
  archivedReason: string | null
  mergedIntoLeadId: string | null
  reasons?: string[]
}
type Pair = { reasons: string[]; a: Record_; b: Record_ }

function dateLabel(value: string | null) {
  return value ? new Date(value).toLocaleDateString() : 'not recorded'
}

function RecordCard({ record, keeper, onChooseKeeper }: { record: Record_; keeper: boolean; onChooseKeeper: () => void }) {
  return <article className={`flex-1 rounded-xl border p-4 ${keeper ? 'border-primary bg-primary/5' : 'border-border'}`}>
    <label className="flex items-start gap-2">
      <input type="radio" className="mt-1" checked={keeper} onChange={onChooseKeeper} aria-label={`Keep ${record.company ?? record.leadId}`} />
      <span>
        <span className="font-medium">{record.company || 'Unnamed business'}</span>
        <span className="block text-xs text-muted-foreground">{keeper ? 'Keeper — this record stays' : 'Will be archived (never deleted)'}</span>
      </span>
    </label>
    <dl className="mt-3 space-y-1 text-sm">
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Location</dt><dd>{record.location || 'Not listed'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Industry</dt><dd>{record.industry || 'Not listed'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Email</dt><dd>{record.emails[0] || record.contactEmail || 'None listed'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Phone</dt><dd>{record.phone || 'None listed'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Contact</dt><dd>{record.contactName || 'No named contact'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Stage</dt><dd className="capitalize">{record.stage || 'new'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Source</dt><dd>{record.source || 'Saved prospect'}</dd></div>
      <div className="flex gap-2"><dt className="w-24 shrink-0 text-muted-foreground">Saved</dt><dd>{dateLabel(record.createdAt)} · updated {dateLabel(record.updatedAt)}</dd></div>
    </dl>
  </article>
}

/**
 * Data hygiene (§3.7): possible duplicates among saved prospects,
 * side by side with sources and dates; manual merge only — keeper
 * retained, other archived and restorable, timeline and tasks moved.
 * Stale records are labelled "Needs review". Nothing auto-merges or
 * deletes, and the 51,888-business dataset is not touched.
 */
export function DataHygieneWorkspace({ workspaceId, onOpenProspect }: { workspaceId: string | null; onOpenProspect: (leadId: string) => void }) {
  const [pairs, setPairs] = useState<Pair[]>([])
  const [stale, setStale] = useState<Record_[]>([])
  const [archived, setArchived] = useState<Record_[]>([])
  const [counts, setCounts] = useState<{ saved: number; pairs: number; stale: number; archived: number } | null>(null)
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState('')
  const [keeperByPair, setKeeperByPair] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); setError('Select a workspace to review data hygiene.'); return }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/crm/data-hygiene?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Data hygiene could not be loaded.')
      setPairs(body.pairs ?? [])
      setStale(body.stale ?? [])
      setArchived(body.archived ?? [])
      setCounts(body.counts ?? null)
      setNote(body.note ?? '')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Data hygiene could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  async function act(payload: Record<string, unknown>, busyKey: string, success: (body: Record<string, unknown>) => string) {
    if (!workspaceId) return
    setBusy(busyKey)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/crm/data-hygiene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, ...payload }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The action could not be completed.')
      setNotice(success(body))
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The action could not be completed.')
    } finally {
      setBusy('')
    }
  }

  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-teal-700 via-emerald-600 to-green-600 p-6 text-white shadow-lg shadow-emerald-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-emerald-100">CRM data quality</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Data hygiene</h2>
      <p className="mt-2 max-w-2xl text-sm text-emerald-100">
        Possible duplicates and stale records among your saved prospects only — the business dataset itself is not changed here.
        Merging is manual: you pick the keeper, the other record is archived (never deleted, restorable), and its timeline and tasks move to the keeper.
        {counts ? ` ${counts.saved} saved prospects · ${counts.pairs} possible duplicate pairs · ${counts.stale} need review · ${counts.archived} archived.` : ''}
      </p>
    </header>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}
    {note && <p role="status" className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{note}</p>}

    <section className="space-y-4">
      <h3 className="flex items-center gap-2 font-semibold"><CopyCheck className="size-5 text-primary" />Possible duplicates</h3>
      {loading ? <p className="text-sm text-muted-foreground">Checking saved prospects…</p>
        : pairs.length === 0 ? <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">No possible duplicates found among saved prospects (same name + city, same email, or same phone).</p>
          : pairs.map((pair) => {
            const pairKey = `${pair.a.leadId}:${pair.b.leadId}`
            const keeperLeadId = keeperByPair[pairKey] ?? pair.a.leadId
            const otherLeadId = keeperLeadId === pair.a.leadId ? pair.b.leadId : pair.a.leadId
            return <article key={pairKey} className="rounded-2xl border border-border bg-card p-5">
              <p className="text-sm font-medium">{pair.reasons.join(' · ')}</p>
              <div className="mt-3 flex flex-col gap-3 md:flex-row">
                <RecordCard record={pair.a} keeper={keeperLeadId === pair.a.leadId} onChooseKeeper={() => setKeeperByPair((current) => ({ ...current, [pairKey]: pair.a.leadId }))} />
                <RecordCard record={pair.b} keeper={keeperLeadId === pair.b.leadId} onChooseKeeper={() => setKeeperByPair((current) => ({ ...current, [pairKey]: pair.b.leadId }))} />
              </div>
              <div className="mt-4 flex flex-wrap items-center gap-3">
                <Button size="sm" disabled={busy === pairKey} onClick={() => void act(
                  { action: 'merge', keeperLeadId, otherLeadId },
                  pairKey,
                  (body) => {
                    const summary = (body.summary ?? {}) as { tasksMoved?: number; timelineEventsMoved?: number }
                    return `Merged. Keeper retained with ${summary.tasksMoved ?? 0} task(s) and ${summary.timelineEventsMoved ?? 0} timeline event(s) moved; the duplicate is archived below and can be restored.`
                  },
                )}>
                  {busy === pairKey ? <Loader2 className="animate-spin" /> : <Merge className="size-4" />}
                  Merge — keep selected, archive the other
                </Button>
                <span className="text-xs text-muted-foreground">Nothing is deleted. No merge happens without this click.</span>
              </div>
            </article>
          })}
    </section>

    <section className="space-y-3">
      <h3 className="flex items-center gap-2 font-semibold"><TriangleAlert className="size-5 text-amber-600" />Needs review (stale)</h3>
      {loading ? null
        : stale.length === 0 ? <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">No stale saved prospects. A prospect is flagged when its contact details have not been confirmed or updated in 6 months, or its only source is an old directory listing.</p>
          : <div className="overflow-hidden rounded-2xl border border-border bg-card"><div className="divide-y divide-border">
            {stale.map((record) => <article key={record.leadId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="font-medium">{record.company || 'Unnamed business'} <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900 dark:bg-amber-950 dark:text-amber-200">Needs review</span></p>
                <p className="mt-0.5 text-xs text-muted-foreground">{(record.reasons ?? []).join(' · ')} · updated {dateLabel(record.updatedAt)} · source {record.source || 'saved prospect'}</p>
              </div>
              <Button size="sm" variant="outline" onClick={() => onOpenProspect(record.leadId)}>Open prospect</Button>
            </article>)}
          </div></div>}
    </section>

    <section className="space-y-3">
      <h3 className="flex items-center gap-2 font-semibold"><ArchiveRestore className="size-5 text-primary" />Archived (merged duplicates)</h3>
      {loading ? null
        : archived.length === 0 ? <p className="rounded-2xl border border-dashed border-border bg-card p-6 text-sm text-muted-foreground">Nothing archived. Merged-away duplicates appear here and can be restored.</p>
          : <div className="overflow-hidden rounded-2xl border border-border bg-card"><div className="divide-y divide-border">
            {archived.map((record) => <article key={record.leadId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <div>
                <p className="font-medium">{record.company || 'Unnamed business'}</p>
                <p className="mt-0.5 text-xs text-muted-foreground">{record.archivedReason || 'Archived'} · {dateLabel(record.archivedAt)}</p>
              </div>
              <Button size="sm" variant="outline" disabled={busy === record.leadId} onClick={() => void act(
                { action: 'restore', leadId: record.leadId },
                record.leadId,
                () => 'Prospect restored. Tasks and timeline moved at merge time stay with the keeper.',
              )}>
                {busy === record.leadId ? <Loader2 className="animate-spin" /> : <ArchiveRestore className="size-4" />}Restore
              </Button>
            </article>)}
          </div></div>}
    </section>
  </div>
}
