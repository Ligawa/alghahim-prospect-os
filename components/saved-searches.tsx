'use client'

import { useCallback, useEffect, useState } from 'react'
import { Bookmark, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { parseSavedSearchFilters, type SavedSearchPayload } from '@/lib/lists'
import type { DatasetFilters } from '@/lib/dataset-filters'

export type SavedSearchSummary = {
  id: string
  name: string
  query: string
  filters: Record<string, unknown>
  updatedAt: string
}

/**
 * Saved searches (Phase 1 §3.4). A saved search is a query, not a
 * snapshot: re-running it restores the same query, location and filter
 * set, and picks up any new matching dataset rows.
 */
export function SavedSearches({ workspaceId, query, location, filters, onRun }: {
  workspaceId: string | null
  query: string
  location: string
  filters: DatasetFilters
  onRun: (payload: SavedSearchPayload) => void
}) {
  const [saved, setSaved] = useState<SavedSearchSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [name, setName] = useState('')
  const [saving, setSaving] = useState(false)
  const [busyId, setBusyId] = useState('')
  const [renamingId, setRenamingId] = useState('')
  const [renameName, setRenameName] = useState('')

  const load = useCallback(async () => {
    if (!workspaceId) {
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const response = await fetch(`/api/saved-searches?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Saved searches could not be loaded.')
      setSaved(body.savedSearches ?? [])
      setError('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Saved searches could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  async function saveCurrent() {
    if (!workspaceId || !name.trim()) return
    setSaving(true)
    setError('')
    try {
      const response = await fetch('/api/saved-searches', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, name, query, filters: { ...filters, location } }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The search could not be saved.')
      setSaved((current) => [body.savedSearch, ...current])
      setName('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The search could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  function reRun(item: SavedSearchSummary) {
    const { location: savedLocation, filters: savedFilters } = parseSavedSearchFilters(item.filters)
    onRun({ query: item.query, location: savedLocation, filters: savedFilters })
  }

  async function rename(item: SavedSearchSummary) {
    if (!workspaceId || !renameName.trim()) return
    setBusyId(item.id)
    setError('')
    try {
      const response = await fetch(`/api/saved-searches/${encodeURIComponent(item.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, name: renameName }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The saved search could not be renamed.')
      setSaved((current) => current.map((row) => (row.id === item.id ? body.savedSearch : row)))
      setRenamingId('')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The saved search could not be renamed.')
    } finally {
      setBusyId('')
    }
  }

  async function remove(item: SavedSearchSummary) {
    if (!workspaceId) return
    setBusyId(item.id)
    setError('')
    try {
      const response = await fetch(`/api/saved-searches/${encodeURIComponent(item.id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The saved search could not be deleted.')
      setSaved((current) => current.filter((row) => row.id !== item.id))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The saved search could not be deleted.')
    } finally {
      setBusyId('')
    }
  }

  const describe = (item: SavedSearchSummary) => {
    const { location: savedLocation, filters: savedFilters } = parseSavedSearchFilters(item.filters)
    const parts = [item.query, savedLocation, savedFilters.category, savedFilters.country, savedFilters.region, savedFilters.city]
      .filter(Boolean)
    if (savedFilters.hasEmail) parts.push('has email')
    if (savedFilters.hasWebsite) parts.push('has website')
    if (savedFilters.hasSocial) parts.push('has social media')
    if (savedFilters.hasContactPerson) parts.push('has a named contact')
    return parts.join(' · ') || 'No query or filters'
  }

  return <section className="rounded-2xl border border-border bg-card p-4" aria-label="Saved searches">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h3 className="flex items-center gap-2 text-sm font-semibold"><Bookmark className="size-4 text-indigo-600" />Saved searches</h3>
      <span className="text-xs text-muted-foreground">Re-running a saved search restores its query, location and filters.</span>
    </div>
    <div className="mt-3 flex flex-wrap items-center gap-2">
      <input
        className="h-10 min-w-52 flex-1 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
        value={name}
        maxLength={100}
        onChange={(event) => setName(event.target.value)}
        placeholder="Name this search, e.g. Kenyan schools with email"
        aria-label="Name for this saved search"
      />
      <Button size="sm" onClick={() => void saveCurrent()} disabled={saving || !name.trim() || !workspaceId}>
        {saving ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}Save this search
      </Button>
    </div>
    {error && <p role="alert" className="mt-3 text-xs text-destructive">{error}</p>}
    {loading ? <p className="mt-3 text-xs text-muted-foreground">Loading saved searches…</p>
      : saved.length === 0 ? <p className="mt-3 text-xs text-muted-foreground">No saved searches yet. Name the current search above to save it.</p>
        : <ul className="mt-3 space-y-2">
          {saved.map((item) => <li key={item.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background px-3 py-2.5">
            <div className="min-w-0 flex-1">
              {renamingId === item.id ? <span className="flex flex-wrap items-center gap-2">
                <input className="h-8 min-w-40 flex-1 rounded-lg border border-input bg-background px-2 text-sm outline-none focus:ring-2 focus:ring-ring" value={renameName} maxLength={100} onChange={(event) => setRenameName(event.target.value)} aria-label="New name for saved search" />
                <Button size="sm" onClick={() => void rename(item)} disabled={busyId === item.id || !renameName.trim()}>Save name</Button>
                <Button size="sm" variant="ghost" onClick={() => setRenamingId('')}>Cancel</Button>
              </span> : <>
                <p className="truncate text-sm font-medium">{item.name}</p>
                <p className="truncate text-xs text-muted-foreground">{describe(item)}</p>
              </>}
            </div>
            {renamingId !== item.id && <span className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" onClick={() => reRun(item)}>Re-run</Button>
              <Button size="sm" variant="ghost" onClick={() => { setRenamingId(item.id); setRenameName(item.name) }}>Rename</Button>
              <Button size="sm" variant="ghost" className="text-destructive hover:bg-destructive/10" onClick={() => void remove(item)} disabled={busyId === item.id}>Delete</Button>
            </span>}
          </li>)}
        </ul>}
  </section>
}
