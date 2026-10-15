'use client'

import { ClipboardCheck, FileText, MessageSquare, PhoneCall } from 'lucide-react'
import { Button } from '@/components/ui/button'

type View = 'Tasks' | 'Outreach'

export function WorkCenter({ onNavigate }: { onNavigate: (view: View) => void }) {
  const actions = [
    { title: 'Create and assign tasks', description: 'Add follow-ups, calls, research and internal work to the team queue.', label: 'Open task board', view: 'Tasks' as const, icon: ClipboardCheck },
    { title: 'Send email', description: 'Create reviewed email sequences and send them through your connected SMTP.', label: 'Open email workspace', view: 'Outreach' as const, icon: FileText },
    { title: 'Send SMS', description: 'Create Kenya SMS campaigns with opt-out protection and delivery tracking.', label: 'Open SMS workspace', view: 'Outreach' as const, icon: MessageSquare },
    { title: 'Record work', description: 'Open a task, log call outcomes, complete work and schedule the next follow-up.', label: 'Open execution board', view: 'Tasks' as const, icon: PhoneCall },
  ]

  return <section className="rounded-2xl border border-border bg-card p-5 shadow-sm" aria-labelledby="work-center-title">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Work center</p><h2 id="work-center-title" className="mt-2 text-xl font-semibold">A place to do the work</h2><p className="mt-1 max-w-2xl text-sm text-muted-foreground">Create tasks, send outreach and record what happened without leaving the dashboard.</p></div>
      <Button variant="outline" size="sm" onClick={() => onNavigate('Tasks')}>Open task board</Button>
    </div>
    <div className="mt-5 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      {actions.map(({ title, description, label, view, icon: Icon }) => <article key={title} className="rounded-xl border border-border bg-background p-4"><Icon className="size-5 text-primary" aria-hidden="true" /><h3 className="mt-3 text-sm font-semibold">{title}</h3><p className="mt-1 min-h-10 text-xs leading-5 text-muted-foreground">{description}</p><Button className="mt-4 w-full" variant="secondary" size="sm" onClick={() => onNavigate(view)}>{label}</Button></article>)}
    </div>
  </section>
}
