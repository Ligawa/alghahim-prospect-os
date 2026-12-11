'use client'

import { useCallback, useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'

type QueueTask = { id: string; lead_id: string | null; title: string; status: string; priority: string; due_at: string | null; task_type: string | null; created_at: string }
type ScoreBreakdownPart = { label: string; points: number; earned: boolean }
type QueueItem =
  | { kind: 'task'; task: QueueTask; reason: 'overdue' | 'due_today' | 'upcoming'; score: number | null; breakdown: ScoreBreakdownPart[] | null }
  | { kind: 'prospect'; leadId: string; company: string | null; reason: 'no_next_step'; score: number | null; breakdown: ScoreBreakdownPart[] | null }

const REASON_LABEL: Record<QueueItem['reason'], string> = { overdue: 'Overdue', due_today: 'Due today', upcoming: 'Upcoming', no_next_step: 'No next step' }

export function TaskQueueWorkspace({ workspaceId, onOpenProspect }: { workspaceId: string | null; onOpenProspect: (leadId: string) => void }) {
  const [queue, setQueue] = useState<QueueItem[]>([])
  const [sort, setSort] = useState<'due' | 'score'>('due')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!workspaceId) { setLoading(false); return }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/tasks/queue?workspaceId=${encodeURIComponent(workspaceId)}&sort=${sort}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Task queue could not be loaded.')
      setQueue(body.queue ?? [])
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Task queue could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId, sort])

  useEffect(() => { void load() }, [load])

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Choose a workspace first.</p>
  if (loading) return <p className="text-sm text-muted-foreground">Loading your queue…</p>

  return (
    <div className="space-y-5">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Engagement</p>
        <h2 className="mt-2 text-2xl font-semibold tracking-tight">Up next</h2>
        <p className="mt-1 text-sm text-muted-foreground">Overdue tasks first, then tasks due today, then prospects with no next step. Each row shows the prospect, the task and its due date, and one action. Completing a task asks for the next step — nothing completes silently.</p>
      </div>
      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button variant={sort === 'due' ? 'default' : 'outline'} size="sm" onClick={() => setSort('due')}>By due date</Button>
        <Button variant={sort === 'score' ? 'default' : 'outline'} size="sm" onClick={() => setSort('score')}>By lead score</Button>
      </div>
      {queue.length === 0 ? (
        <p className="rounded-2xl border border-dashed border-border p-6 text-sm text-muted-foreground">Nothing open. No overdue, due-today or upcoming tasks, and every saved prospect has a next step.</p>
      ) : (
        <ul className="space-y-3">
          {queue.map((item) => (
            <li key={item.kind === 'task' ? `task-${item.task.id}` : `prospect-${item.leadId}`} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card p-4">
              <div className="min-w-0">
                <p className="text-sm font-medium">{item.kind === 'task' ? item.task.title : item.company ?? 'Prospect'}</p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {REASON_LABEL[item.reason]}
                  {item.kind === 'task' && item.task.due_at ? ` · due ${new Date(item.task.due_at).toLocaleDateString()}` : ''}
                  {item.score !== null && item.score !== undefined ? ` · lead score ${item.score}` : ''}
                </p>
                {item.breakdown && <details className="mt-1 text-xs text-muted-foreground">
                  <summary className="cursor-pointer hover:text-foreground">Why this score</summary>
                  <ul className="mt-1 space-y-0.5">
                    {item.breakdown.map((part) => <li key={part.label} className={part.earned ? '' : 'opacity-60'}>{part.earned ? `+${part.points}` : '0'} · {part.label}</li>)}
                  </ul>
                </details>}
              </div>
              {item.kind === 'task' && item.task.lead_id ? (
                <Button size="sm" variant="outline" onClick={() => onOpenProspect(item.task.lead_id as string)}>Open prospect</Button>
              ) : item.kind === 'prospect' ? (
                <Button size="sm" variant="outline" onClick={() => onOpenProspect(item.leadId)}>Set a next step</Button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
