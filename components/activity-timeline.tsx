'use client'

import { useEffect, useState } from 'react'
import { Activity, Phone, Mail, CheckCircle2, FileText, MessageSquare } from 'lucide-react'

type Event = { id: string; event_type: string; details: Record<string, string>; created_at: string }
const icons = { call: Phone, email: Mail, task_completed: CheckCircle2, note: FileText, default: MessageSquare }

export function ActivityTimeline({ leadId }: { leadId: string }) {
  const [events, setEvents] = useState<Event[]>([])
  const [loading, setLoading] = useState(true)
  useEffect(() => { const load = () => fetch(`/api/activities?leadId=${encodeURIComponent(leadId)}`).then((response) => response.json()).then((body) => setEvents(body.activities ?? [])).finally(() => setLoading(false)); load(); const listener = (event: CustomEvent<{ leadId?: string }>) => { if (event.detail?.leadId === leadId) load() }; window.addEventListener('prospect-activity-recorded', listener as EventListener); return () => window.removeEventListener('prospect-activity-recorded', listener as EventListener) }, [leadId])
  return <section className="mt-6 rounded-2xl border border-border bg-card p-5"><div className="flex items-center gap-3"><div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary"><Activity className="size-4" /></div><div><p className="font-mono text-xs uppercase tracking-[0.18em] text-primary">Prospect history</p><h3 className="mt-1 text-lg font-semibold">Activity timeline</h3></div></div>{loading ? <p className="mt-5 text-sm text-muted-foreground">Loading activity…</p> : events.length === 0 ? <p className="mt-5 rounded-xl bg-muted/50 p-4 text-sm text-muted-foreground">No activity recorded yet. New tasks, calls, notes, and outreach will appear here.</p> : <div className="mt-5 flex flex-col gap-4">{events.map((event) => { const Icon = icons[event.event_type as keyof typeof icons] ?? icons.default; return <div key={event.id} className="flex gap-3"><div className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full border border-border bg-background text-muted-foreground"><Icon className="size-3.5" /></div><div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><p className="text-sm font-medium capitalize">{event.event_type.replaceAll('_', ' ')}</p><time className="text-xs text-muted-foreground">{new Date(event.created_at).toLocaleString()}</time></div><p className="mt-1 text-sm leading-6 text-muted-foreground">{event.details?.summary ?? event.details?.note ?? 'Activity recorded for this prospect.'}</p></div></div>})}</div>}</section>
}
