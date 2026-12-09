'use client'

import { Activity, CheckCircle2, FileText, Mail, MessageSquare, Phone } from 'lucide-react'

type ActivityEvent = {
  id: string
  event_type: string
  details: Record<string, string>
  created_at: string
}

const icons = { call: Phone, email: Mail, task_completed: CheckCircle2, note: FileText }

export function ActivityFeed({ events }: { events: ActivityEvent[] }) {
  return <section className="overflow-hidden rounded-lg border border-border bg-card">
    <div className="flex items-center gap-2 border-b border-border px-4 py-3"><Activity className="size-4 text-primary" /><h3 className="text-sm font-semibold">Recent activity</h3></div>
    {!events.length
      ? <p className="p-5 text-sm text-muted-foreground">Calls, notes, tasks, and outreach activity will appear here.</p>
      : <div className="divide-y divide-border">{events.map((event) => {
        const Icon = icons[event.event_type as keyof typeof icons] ?? MessageSquare
        return <article key={event.id} className="flex gap-3 px-4 py-3">
          <span className="mt-0.5 grid size-7 shrink-0 place-items-center rounded-full bg-muted"><Icon className="size-3.5 text-muted-foreground" /></span>
          <div className="min-w-0"><p className="text-sm font-medium">{event.details?.summary || event.event_type.replaceAll('_', ' ')}</p><time className="mt-1 block text-xs text-muted-foreground">{new Date(event.created_at).toLocaleString()}</time></div>
        </article>
      })}</div>}
  </section>
}
