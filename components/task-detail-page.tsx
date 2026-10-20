'use client'

import { useState } from 'react'
import Link from 'next/link'
import { ArrowLeft, CheckCircle2, Clock3, Mail, Save, Target } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Task = { id: string; title: string; description: string | null; status: string; priority: string; due_at: string | null; assigned_to: string | null; lead_id: string | null; task_type: string | null; outcome: string | null; metadata: Record<string, unknown> | null; created_at: string }

export function TaskDetailPage({ task }: { task: Task }) {
  const [current, setCurrent] = useState(task)
  const [notes, setNotes] = useState(typeof task.metadata?.conversation_notes === 'string' ? task.metadata.conversation_notes : '')
  const [completion, setCompletion] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const completed = ['done', 'completed'].includes(current.status)

  async function update(payload: Record<string, unknown>) {
    setBusy(true); setMessage('')
    try {
      const response = await fetch('/api/tasks', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: current.id, ...payload }), cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error || 'Unable to update task.')
      setCurrent(body.task); setMessage('Task updated.')
    } catch (error) { setMessage(error instanceof Error ? error.message : 'Unable to update task.') } finally { setBusy(false) }
  }

  async function complete(outcome: 'closed_won' | 'lost') {
    await update({ status: 'completed', outcome, metadata: { ...(current.metadata ?? {}), conversation_notes: notes, outcome } })
    setCompletion(false)
  }

  return <main className="min-h-screen bg-background text-foreground"><div className="flex min-h-screen"><aside className="hidden w-72 shrink-0 flex-col border-r border-border bg-card p-5 lg:flex"><div className="flex items-center gap-3 border-b border-border pb-5"><div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground"><Target className="size-5" /></div><div><p className="font-mono text-[10px] uppercase tracking-[0.18em] text-muted-foreground">Alghahim</p><p className="font-semibold">Prospect OS</p></div></div><nav className="mt-6 flex flex-col gap-1">{['Overview', 'Prospects', 'Outreach', 'Tasks', 'Reports', 'Settings'].map((item) => <Link key={item} href={item === 'Tasks' ? '/tasks' : '/'} className={`rounded-lg px-3 py-2 text-sm ${item === 'Tasks' ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted'}`}>{item}</Link>)}</nav></aside><section className="min-w-0 flex-1"><header className="border-b border-border bg-card"><div className="mx-auto flex max-w-5xl items-center justify-between px-6 py-5"><Link href="/tasks" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" />All tasks</Link><span className="font-mono text-xs uppercase tracking-[0.18em] text-muted-foreground">Task workspace</span></div></header><div className="mx-auto max-w-5xl space-y-6 px-6 py-8"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">{current.task_type || 'Operational task'}</p><h1 className="mt-2 max-w-3xl text-3xl font-semibold tracking-tight">{current.title}</h1><p className="mt-3 max-w-2xl text-sm leading-6 text-muted-foreground">{current.description || 'Work this task, capture the customer response, and record the next commercial outcome.'}</p></div><div className="grid gap-4 md:grid-cols-3"><div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Status</p><p className="mt-2 font-medium">{completed ? 'Completed' : current.status}</p></div><div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Priority</p><p className="mt-2 font-medium">{current.priority}</p></div><div className="rounded-2xl border border-border bg-card p-4"><p className="text-xs uppercase tracking-wide text-muted-foreground">Due</p><p className="mt-2 font-medium">{current.due_at ? new Date(current.due_at).toLocaleString() : 'No due date'}</p></div></div><section className="rounded-2xl border border-border bg-card p-6"><div className="flex items-center gap-3"><Mail className="size-5 text-primary" /><div><h2 className="font-semibold">Work this task</h2><p className="text-sm text-muted-foreground">Capture the real customer interaction, not just a completion status.</p></div></div><textarea value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Write the outcome of the conversation, customer response, offer details, or next action..." className="mt-5 min-h-36 w-full rounded-xl border border-border bg-background p-4 text-sm" />{message && <p className="mt-3 text-sm text-muted-foreground">{message}</p>}<div className="mt-4 flex flex-wrap gap-2"><Button variant="outline" disabled={busy} onClick={() => void update({ metadata: { ...(current.metadata ?? {}), conversation_notes: notes } })}><Save className="mr-2 size-4" />Save notes</Button>{!completed && <Button disabled={busy} onClick={() => setCompletion(true)}><CheckCircle2 className="mr-2 size-4" />Mark complete</Button>}{completed && <Button variant="outline" disabled={busy} onClick={() => void update({ status: 'todo', outcome: null })}><Clock3 className="mr-2 size-4" />Reopen task</Button>}</div>{completion && <div className="mt-5 rounded-xl border border-primary/20 bg-primary/5 p-4"><p className="font-medium">How did this opportunity end?</p><p className="mt-1 text-sm text-muted-foreground">Choose one outcome before closing the task.</p><div className="mt-3 flex gap-2"><Button disabled={busy} onClick={() => void complete('closed_won')}>Closed deal</Button><Button variant="outline" disabled={busy} onClick={() => void complete('lost')}>Lost customer</Button></div></div>}</section></div></section></div></main>
}
