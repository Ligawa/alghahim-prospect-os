'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

type OverdueTask = { id: string; lead_id: string | null; title: string; status: string; priority: string; due_at: string | null; task_type: string | null; created_at: string }
type NoNextStep = { leadId: string; company: string | null; industry: string | null; location: string | null }

export function TriageWorkspace({ workspaceId, onOpenProspect }: { workspaceId: string | null; onOpenProspect: (leadId: string) => void }) {
  const [noNextStep, setNoNextStep] = useState<NoNextStep[]>([])
  const [overdueTasks, setOverdueTasks] = useState<OverdueTask[]>([])
  const [archivedCount, setArchivedCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [archiveLeadId, setArchiveLeadId] = useState<string | null>(null)
  const [archiveReason, setArchiveReason] = useState('')

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/triage?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Triage could not be loaded.')
      setNoNextStep(body.noNextStep ?? [])
      setOverdueTasks(body.overdueTasks ?? [])
      setArchivedCount(body.counts?.archived ?? 0)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Triage could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  async function archive(leadId: string) {
    if (!workspaceId || !archiveReason.trim()) return
    setBusy(true); setError(''); setNotice('')
    try {
      const response = await fetch('/api/triage/archive', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId, reason: archiveReason.trim(), workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Prospect could not be archived from triage.')
      setArchiveLeadId(null); setArchiveReason('')
      setNotice('Archived from triage. The prospect stays in your CRM — only this list hides it.')
      await load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Prospect could not be archived from triage.')
    } finally {
      setBusy(false)
    }
  }

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Choose a workspace first.</p>
  if (loading) return <p className="text-sm text-muted-foreground">Loading triage…</p>

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Engagement</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Needs attention</h2>
        <p className="mt-1 text-sm text-muted-foreground">Prospects with no next step and overdue tasks, in one place. For each prospect you can set a next step, enrol them in a sequence, set a task — or archive them from triage with a reason. Archiving never deletes the prospect.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
      {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}
      <p className="text-sm text-muted-foreground">{noNextStep.length} prospect(s) with no next step · {overdueTasks.length} overdue task(s){archivedCount > 0 ? ` · ${archivedCount} archived from triage` : ''}</p>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="font-semibold">Prospects with no next step</h3>
        {noNextStep.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">Every saved prospect has a next step.</p> : (
          <ul className="mt-3 space-y-3">
            {noNextStep.map((prospect) => (
              <li key={prospect.leadId} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0"><p className="text-sm font-medium">{prospect.company ?? 'Prospect'}</p><p className="mt-0.5 text-xs text-muted-foreground">{[prospect.industry, prospect.location].filter(Boolean).join(' · ') || 'No details'}</p></div>
                  <div className="flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={() => onOpenProspect(prospect.leadId)}>Set a next step</Button>
                    <Button size="sm" variant="outline" onClick={() => setArchiveLeadId(archiveLeadId === prospect.leadId ? null : prospect.leadId)}>Archive</Button>
                  </div>
                </div>
                {archiveLeadId === prospect.leadId && (
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <input className="h-10 min-w-64 flex-1 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={archiveReason} onChange={(event) => setArchiveReason(event.target.value)} placeholder="Reason for archiving from triage" />
                    <Button size="sm" onClick={() => void archive(prospect.leadId)} disabled={busy || !archiveReason.trim()}>Archive from triage</Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="rounded-2xl border border-border bg-card p-5">
        <h3 className="font-semibold">Overdue tasks</h3>
        {overdueTasks.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">No overdue tasks.</p> : (
          <ul className="mt-3 space-y-2">
            {overdueTasks.map((task) => (
              <li key={task.id} className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-2 text-sm first:border-t-0 first:pt-0">
                <span><span className="font-medium">{task.title}</span> <span className="text-muted-foreground">{task.due_at ? `· due ${new Date(task.due_at).toLocaleDateString()}` : ''} · {task.priority}</span></span>
                {task.lead_id && <Button size="sm" variant="outline" onClick={() => onOpenProspect(task.lead_id as string)}>Open prospect</Button>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
