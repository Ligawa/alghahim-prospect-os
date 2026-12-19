'use client'

import { useCallback, useEffect, useState } from 'react'
import { Building2, ListChecks, Loader2, MapPin, Phone, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type ListSummary = { id: string; name: string; description: string | null; memberCount: number; updatedAt: string }
type ListMember = {
  leadId: string
  company: string | null
  industry: string | null
  location: string | null
  website: string | null
  phone: string | null
  emails: string[] | null
  contactName: string | null
  addedAt: string
}

/**
 * Lists workspace (Phase 1 §3.3). Lists are per-user in Phase 1. Deleting
 * a list removes only its membership rows — the prospects stay in the CRM,
 * and the delete confirm step says so plainly.
 */
export function ListsWorkspace({ workspaceId, userId }: { workspaceId: string | null; userId?: string }) {
  const [lists, setLists] = useState<ListSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [newName, setNewName] = useState('')
  const [newDescription, setNewDescription] = useState('')
  const [creating, setCreating] = useState(false)
  const [openList, setOpenList] = useState<ListSummary | null>(null)
  const [members, setMembers] = useState<ListMember[]>([])
  const [membersLoading, setMembersLoading] = useState(false)
  const [renameName, setRenameName] = useState('')
  const [renameDescription, setRenameDescription] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [busy, setBusy] = useState(false)

  const loadLists = useCallback(async () => {
    if (!workspaceId || !userId) {
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/lists?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Lists could not be loaded.')
      setLists(body.lists ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Lists could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId, userId])

  useEffect(() => { void loadLists() }, [loadLists])

  const open = useCallback(async (list: ListSummary) => {
    if (!workspaceId) return
    setOpenList(list)
    setRenameName(list.name)
    setRenameDescription(list.description ?? '')
    setConfirmDelete(false)
    setMembersLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/lists/${encodeURIComponent(list.id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'List members could not be loaded.')
      setMembers(body.members ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'List members could not be loaded.')
    } finally {
      setMembersLoading(false)
    }
  }, [workspaceId])

  async function createList() {
    if (!workspaceId) return
    setCreating(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch('/api/lists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, name: newName, description: newDescription || undefined }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The list could not be created.')
      setLists((current) => [body.list, ...current])
      setNewName('')
      setNewDescription('')
      setNotice(`List "${body.list.name}" created.`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The list could not be created.')
    } finally {
      setCreating(false)
    }
  }

  async function renameList() {
    if (!openList || !workspaceId) return
    setRenaming(true)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/lists/${encodeURIComponent(openList.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, name: renameName, description: renameDescription }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The list could not be renamed.')
      setLists((current) => current.map((list) => (list.id === openList.id ? { ...list, name: body.list.name, description: body.list.description } : list)))
      setOpenList((current) => (current ? { ...current, name: body.list.name, description: body.list.description } : current))
      setNotice(`List renamed to "${body.list.name}".`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The list could not be renamed.')
    } finally {
      setRenaming(false)
    }
  }

  async function deleteList() {
    if (!openList || !workspaceId) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/lists/${encodeURIComponent(openList.id)}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The list could not be deleted.')
      setLists((current) => current.filter((list) => list.id !== openList.id))
      setNotice(`List "${openList.name}" deleted. The prospects in it are still in your CRM.`)
      setOpenList(null)
      setMembers([])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The list could not be deleted.')
    } finally {
      setBusy(false)
    }
  }

  async function removeMember(leadId: string) {
    if (!openList || !workspaceId) return
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/lists/${encodeURIComponent(openList.id)}/members`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, leadId }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The prospect could not be removed from the list.')
      setMembers((current) => current.filter((member) => member.leadId !== leadId))
      setLists((current) => current.map((list) => (list.id === openList.id ? { ...list, memberCount: Math.max(0, list.memberCount - 1) } : list)))
      setNotice('Prospect removed from the list. It is still in your CRM.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The prospect could not be removed from the list.')
    } finally {
      setBusy(false)
    }
  }

  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-orange-800 via-orange-700 to-amber-700 p-6 text-white shadow-lg shadow-orange-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-orange-100">Prospect lists</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Lists</h2>
      <p className="mt-2 max-w-2xl text-sm text-orange-100">Group saved prospects into lists for a pilot, a campaign, or a follow-up round. A prospect can belong to more than one list, and deleting a list never deletes the prospects in it.</p>
    </header>

    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}

    {openList ? <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" size="sm" onClick={() => { setOpenList(null); setMembers([]); setConfirmDelete(false) }}>← All lists</Button>
        <span className="text-xs text-muted-foreground">{members.length} {members.length === 1 ? 'prospect' : 'prospects'} in this list</span>
      </div>
      <div className="rounded-2xl border border-border bg-card p-5">
        <div className="grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">List name
            <input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={renameName} maxLength={100} onChange={(event) => setRenameName(event.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Description
            <input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={renameDescription} maxLength={500} onChange={(event) => setRenameDescription(event.target.value)} placeholder="Optional" />
          </label>
          <Button className="self-end" onClick={() => void renameList()} disabled={renaming || !renameName.trim() || (renameName.trim() === openList.name && renameDescription.trim() === (openList.description ?? ''))}>{renaming ? 'Renaming…' : 'Rename list'}</Button>
        </div>
        <div className="mt-4 border-t border-border pt-4">
          {confirmDelete ? <div className="flex flex-wrap items-center gap-3 rounded-xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
            <p className="flex-1">Delete &ldquo;{openList.name}&rdquo;? The list and its memberships will be removed, but <strong>all {members.length} prospects stay in your CRM</strong> — nothing about the prospects themselves is deleted.</p>
            <Button size="sm" variant="destructive" onClick={() => void deleteList()} disabled={busy}>{busy ? 'Deleting…' : 'Yes, delete the list'}</Button>
            <Button size="sm" variant="outline" onClick={() => setConfirmDelete(false)}>Keep the list</Button>
          </div> : <Button size="sm" variant="outline" className="text-destructive hover:bg-destructive/10" onClick={() => setConfirmDelete(true)}><Trash2 data-icon="inline-start" />Delete list</Button>}
        </div>
      </div>
      {membersLoading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading members…</p>
        : members.length === 0 ? <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><p className="font-medium">No prospects in this list yet</p><p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">Add saved prospects from Companies, the prospect detail page, or search results.</p></div>
          : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {members.map((member, index) => {
              const tones = ['from-sky-50 to-white border-sky-100 dark:from-sky-950/30 dark:to-card dark:border-sky-950', 'from-orange-50 to-white border-orange-100 dark:from-orange-950/30 dark:to-card dark:border-orange-950', 'from-emerald-50 to-white border-emerald-100 dark:from-emerald-950/30 dark:to-card dark:border-emerald-950']
              return <article key={member.leadId} className={`rounded-2xl border bg-gradient-to-br p-5 shadow-sm dark:from-card dark:to-card dark:border-border ${tones[index % tones.length]}`}>
                <div className="flex items-start gap-3">
                  <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white text-orange-800 shadow-sm dark:bg-card dark:text-orange-200"><Building2 className="size-5" /></span>
                  <div className="min-w-0 flex-1"><h3 className="truncate font-semibold">{member.company || 'Unnamed business'}</h3><p className="mt-1 text-xs text-muted-foreground">{member.industry || 'Business'}{member.location ? ` · ${member.location}` : ''}</p>{member.contactName && <p className="mt-1 truncate text-xs text-muted-foreground">Contact: <span className="font-medium text-foreground">{member.contactName}</span></p>}</div>
                </div>
                <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
                  {member.phone && <a href={`tel:${member.phone}`} className="inline-flex items-center gap-1.5 hover:text-foreground"><Phone className="size-3.5" />{member.phone}</a>}
                  {member.emails?.length ? <a href={`mailto:${member.emails[0]}`} className="truncate hover:text-foreground">{member.emails[0]}</a> : <span>No email listed</span>}
                  {member.location && <span className="inline-flex items-center gap-1.5"><MapPin className="size-3.5" />{member.location}</span>}
                </div>
                <div className="mt-5 border-t border-border/70 pt-4"><Button size="sm" variant="outline" onClick={() => void removeMember(member.leadId)} disabled={busy}>Remove from list</Button></div>
              </article>
            })}
          </div>}
    </section> : <>
      <section className="rounded-2xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold">Create a list</h3>
        <div className="mt-3 grid gap-3 md:grid-cols-[1fr_1fr_auto]">
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">List name
            <input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={newName} maxLength={100} onChange={(event) => setNewName(event.target.value)} placeholder="e.g. Nairobi schools — pilot" />
          </label>
          <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Description
            <input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={newDescription} maxLength={500} onChange={(event) => setNewDescription(event.target.value)} placeholder="Optional" />
          </label>
          <Button className="self-end" onClick={() => void createList()} disabled={creating || !newName.trim()}>{creating ? 'Creating…' : 'Create list'}</Button>
        </div>
      </section>
      {loading ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading lists…</p>
        : lists.length === 0 ? <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><ListChecks className="mx-auto size-9 text-orange-700" /><p className="mt-3 font-medium">No lists yet</p><p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">Create your first list above, then add saved prospects to it from Companies, a prospect record, or search results.</p></div>
          : <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {lists.map((list) => <article key={list.id} className="rounded-2xl border border-border bg-card p-5 shadow-sm">
              <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="truncate font-semibold">{list.name}</h3>{list.description && <p className="mt-1 text-xs text-muted-foreground">{list.description}</p>}</div><span className="shrink-0 rounded-full bg-orange-100 px-2.5 py-1 text-[10px] font-semibold text-orange-800 dark:bg-orange-950 dark:text-orange-200">{list.memberCount} {list.memberCount === 1 ? 'prospect' : 'prospects'}</span></div>
              <p className="mt-3 text-xs text-muted-foreground">Updated {new Date(list.updatedAt).toLocaleDateString()}</p>
              <div className="mt-4 border-t border-border pt-4"><Button size="sm" variant="outline" onClick={() => void open(list)}>Open list</Button></div>
            </article>)}
          </div>}
    </>}
  </div>
}
