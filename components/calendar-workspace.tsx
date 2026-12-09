'use client'

import { type FormEvent, useEffect, useMemo, useState } from 'react'
import { CalendarDays, ChevronLeft, ChevronRight, Clock3, Plus, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type CalendarEvent = {
  id: string
  title: string
  description: string | null
  event_type: 'meeting' | 'call' | 'follow_up' | 'other'
  starts_at: string
  ends_at: string
  created_by?: string
  source: 'calendar' | 'task' | 'deal'
}

const eventLabels: Record<CalendarEvent['event_type'], string> = {
  meeting: 'Meeting',
  call: 'Call',
  follow_up: 'Follow-up',
  other: 'Other',
}
const eventColors: Record<CalendarEvent['event_type'], string> = {
  meeting: 'border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-200',
  call: 'border-violet-200 bg-violet-50 text-violet-800 dark:border-violet-900 dark:bg-violet-950/40 dark:text-violet-200',
  follow_up: 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200',
  other: 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200',
}

function dayKey(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function monthRange(date: Date) {
  return {
    from: new Date(date.getFullYear(), date.getMonth(), 1).toISOString(),
    to: new Date(date.getFullYear(), date.getMonth() + 1, 1).toISOString(),
  }
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

export function CalendarWorkspace({
  workspaceId,
  tasks,
  outcomes,
  contacts,
}: {
  workspaceId: string | null
  tasks: { id: string; title: string; description: string | null; status: string; due_at: string | null }[]
  outcomes: { lead_id: string; stage: string; next_action: string | null; next_action_at: string | null }[]
  contacts: { lead_id: string; company?: string | null }[]
}) {
  const [month, setMonth] = useState(() => new Date())
  const [selectedDay, setSelectedDay] = useState(() => dayKey(new Date()))
  const [events, setEvents] = useState<CalendarEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [deletingId, setDeletingId] = useState('')
  const [showForm, setShowForm] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [form, setForm] = useState({
    title: '',
    eventType: 'meeting' as CalendarEvent['event_type'],
    startsAt: '',
    duration: '30',
    description: '',
  })

  const range = useMemo(() => monthRange(month), [month])

  useEffect(() => {
    let active = true
    async function loadEvents() {
      if (!workspaceId) {
        setEvents([])
        setLoading(false)
        return
      }
      setLoading(true)
      setError('')
      try {
        const params = new URLSearchParams({ workspaceId, from: range.from, to: range.to })
        const response = await fetch(`/api/calendar?${params}`, { cache: 'no-store' })
        const body = await response.json()
        if (!response.ok) throw new Error(body.error ?? 'Calendar events could not be loaded.')
        if (active) setEvents(body.events ?? [])
      } catch (reason) {
        if (active) setError(reason instanceof Error ? reason.message : 'Calendar events could not be loaded.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void loadEvents()
    return () => { active = false }
  }, [range, workspaceId])

  const days = useMemo(() => {
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const offset = (first.getDay() + 6) % 7
    const start = new Date(first)
    start.setDate(first.getDate() - offset)
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start)
      date.setDate(start.getDate() + index)
      return date
    })
  }, [month])

  const calendarItems = useMemo(() => {
    const from = Date.parse(range.from)
    const to = Date.parse(range.to)
    const contactNames = new Map(contacts.map((contact) => [contact.lead_id, contact.company || 'Company']))
    const taskItems: CalendarEvent[] = tasks.flatMap((task) => {
      if (!task.due_at || ['done', 'completed'].includes(task.status)) return []
      const start = new Date(task.due_at)
      if (start.getTime() < from || start.getTime() >= to) return []
      return [{
        id: `task:${task.id}`,
        title: task.title,
        description: task.description,
        event_type: 'follow_up',
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + 30 * 60000).toISOString(),
        source: 'task',
      }]
    })
    const dealItems: CalendarEvent[] = outcomes.flatMap((deal) => {
      if (!deal.next_action_at || !deal.next_action || ['won', 'lost'].includes(deal.stage)) return []
      const start = new Date(deal.next_action_at)
      if (start.getTime() < from || start.getTime() >= to) return []
      return [{
        id: `deal:${deal.lead_id}`,
        title: `${deal.next_action} · ${contactNames.get(deal.lead_id) ?? 'Company'}`,
        description: null,
        event_type: 'follow_up',
        starts_at: start.toISOString(),
        ends_at: new Date(start.getTime() + 30 * 60000).toISOString(),
        source: 'deal',
      }]
    })
    return [
      ...events.map((event) => ({ ...event, source: 'calendar' as const })),
      ...taskItems,
      ...dealItems,
    ]
  }, [contacts, events, outcomes, range, tasks])

  const eventsByDay = useMemo(() => {
    const grouped = new Map<string, CalendarEvent[]>()
    for (const event of calendarItems) {
      const key = dayKey(new Date(event.starts_at))
      grouped.set(key, [...(grouped.get(key) ?? []), event])
    }
    return grouped
  }, [calendarItems])
  const selectedEvents = (eventsByDay.get(selectedDay) ?? []).slice().sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  function changeMonth(amount: number) {
    setMonth((current) => new Date(current.getFullYear(), current.getMonth() + amount, 1))
  }

  function selectDay(date: Date) {
    setSelectedDay(dayKey(date))
    if (date.getMonth() !== month.getMonth() || date.getFullYear() !== month.getFullYear()) {
      setMonth(new Date(date.getFullYear(), date.getMonth(), 1))
    }
  }

  function openForm() {
    const date = new Date(`${selectedDay}T09:00`)
    const localDate = new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
    setForm({ title: '', eventType: 'meeting', startsAt: localDate, duration: '30', description: '' })
    setError('')
    setNotice('')
    setShowForm(true)
  }

  async function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!workspaceId || !form.startsAt) return
    setSaving(true)
    setError('')
    setNotice('')
    const start = new Date(form.startsAt)
    const end = new Date(start.getTime() + Number(form.duration) * 60000)
    try {
      const response = await fetch('/api/calendar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId,
          title: form.title,
          eventType: form.eventType,
          startsAt: start.toISOString(),
          endsAt: end.toISOString(),
          description: form.description,
        }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Calendar event could not be saved.')
      setEvents((current) => [...current, body.event])
      setSelectedDay(dayKey(start))
      setMonth(new Date(start.getFullYear(), start.getMonth(), 1))
      setShowForm(false)
      setNotice('Calendar event added.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Calendar event could not be saved.')
    } finally {
      setSaving(false)
    }
  }

  async function deleteEvent(id: string) {
    if (!workspaceId) return
    setDeletingId(id)
    setError('')
    setNotice('')
    try {
      const params = new URLSearchParams({ workspaceId })
      const response = await fetch(`/api/calendar/${id}?${params}`, { method: 'DELETE' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Calendar event could not be deleted.')
      setEvents((current) => current.filter((item) => item.id !== id))
      setNotice('Calendar event deleted.')
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Calendar event could not be deleted.')
    } finally {
      setDeletingId('')
    }
  }

  return <div className="space-y-5">
    <div className="flex flex-wrap items-end justify-between gap-3">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.12em] text-sky-700 dark:text-sky-300">Work management</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">Calendar</h2>
        <p className="mt-1 text-sm text-muted-foreground">Keep customer meetings and follow-ups visible to your workspace.</p>
      </div>
      <Button onClick={openForm} disabled={!workspaceId}><Plus data-icon="inline-start" />Schedule event</Button>
    </div>

    {error && <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {notice && <p role="status" className="rounded-md border border-primary/30 bg-primary/5 px-3 py-2 text-sm text-primary">{notice}</p>}

    {showForm && <form onSubmit={createEvent} className="grid gap-3 rounded-lg border border-border bg-card p-4 sm:grid-cols-2">
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">Event title
        <input required maxLength={160} value={form.title} onChange={(event) => setForm((current) => ({ ...current, title: event.target.value }))} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" placeholder="e.g. Product walkthrough with Acme" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Type
        <select value={form.eventType} onChange={(event) => setForm((current) => ({ ...current, eventType: event.target.value as CalendarEvent['event_type'] }))} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground">
          <option value="meeting">Meeting</option><option value="call">Call</option><option value="follow_up">Follow-up</option><option value="other">Other</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Starts
        <input required type="datetime-local" value={form.startsAt} onChange={(event) => setForm((current) => ({ ...current, startsAt: event.target.value }))} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground" />
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Duration
        <select value={form.duration} onChange={(event) => setForm((current) => ({ ...current, duration: event.target.value }))} className="h-10 rounded-md border border-input bg-background px-3 text-sm text-foreground">
          <option value="15">15 minutes</option><option value="30">30 minutes</option><option value="60">1 hour</option><option value="90">90 minutes</option><option value="120">2 hours</option>
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground sm:col-span-2">Notes
        <textarea maxLength={2000} rows={2} value={form.description} onChange={(event) => setForm((current) => ({ ...current, description: event.target.value }))} className="rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground" placeholder="Add context for the team" />
      </label>
      <div className="flex gap-2 sm:col-span-2"><Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save event'}</Button><Button type="button" variant="outline" onClick={() => setShowForm(false)}>Cancel</Button></div>
    </form>}

    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(280px,.8fr)]">
      <section className="min-w-0 overflow-hidden rounded-2xl border border-sky-100 bg-gradient-to-br from-sky-50/80 via-card to-indigo-50/60 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-card dark:to-indigo-950/20">
        <div className="flex items-center justify-between border-b border-border px-4 py-3">
          <div className="flex items-center gap-2"><CalendarDays className="size-4 text-primary" /><h3 className="text-sm font-semibold">{month.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</h3></div>
          <div className="flex gap-1">
            <Button aria-label="Previous month" variant="outline" size="icon-sm" onClick={() => changeMonth(-1)}><ChevronLeft /></Button>
            <Button aria-label="Next month" variant="outline" size="icon-sm" onClick={() => changeMonth(1)}><ChevronRight /></Button>
          </div>
        </div>
        <div className="grid grid-cols-7 border-b border-border text-center text-[10px] font-medium uppercase text-muted-foreground">
          {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((day) => <div key={day} className="py-2">{day}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((day) => {
            const key = dayKey(day)
            const currentMonth = day.getMonth() === month.getMonth()
            const count = eventsByDay.get(key)?.length ?? 0
            return <button key={key} type="button" onClick={() => selectDay(day)} aria-pressed={selectedDay === key} className={`flex min-h-14 flex-col items-center gap-1 border-b border-r border-border p-2 text-sm transition hover:bg-muted sm:min-h-20 ${currentMonth ? '' : 'text-muted-foreground/50'} ${selectedDay === key ? 'bg-primary/5 ring-1 ring-inset ring-primary/40' : ''}`}>
              <span className={`grid size-7 place-items-center rounded-full ${dayKey(new Date()) === key ? 'bg-primary text-primary-foreground' : ''}`}>{day.getDate()}</span>
              {count > 0 && <span className="h-1 w-1 rounded-full bg-primary" aria-label={`${count} events`} />}
            </button>
          })}
        </div>
        {loading && <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Loading events…</p>}
        {!workspaceId && <p className="border-t border-border px-4 py-3 text-xs text-muted-foreground">Select or create a workspace to use its calendar.</p>}
      </section>

      <section className="rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 via-card to-violet-50/50 shadow-sm dark:border-slate-800 dark:from-slate-900 dark:via-card dark:to-violet-950/20">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold">{new Date(`${selectedDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">{selectedEvents.length} {selectedEvents.length === 1 ? 'event' : 'events'}</p>
        </div>
        <div className="max-h-[34rem] space-y-2 overflow-y-auto p-3">
          {selectedEvents.length === 0 && !loading && <p className="py-8 text-center text-sm text-muted-foreground">No events scheduled for this day.</p>}
          {selectedEvents.map((event) => <article key={event.id} className={`rounded-xl border p-3 ${eventColors[event.event_type]}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0"><span className="text-[10px] font-semibold uppercase tracking-wide">{eventLabels[event.event_type]}{event.source !== 'calendar' ? ` · ${event.source}` : ''}</span><h4 className="mt-1 break-words text-sm font-medium text-foreground">{event.title}</h4></div>
              {event.source === 'calendar' && <Button variant="ghost" size="icon-sm" aria-label={`Delete ${event.title}`} disabled={deletingId === event.id} onClick={() => void deleteEvent(event.id)}><Trash2 className="size-4 text-muted-foreground" /></Button>}
            </div>
            <p className="mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground"><Clock3 className="size-3.5" />{formatTime(event.starts_at)}–{formatTime(event.ends_at)}</p>
            {event.description && <p className="mt-2 whitespace-pre-wrap text-xs leading-5 text-muted-foreground">{event.description}</p>}
          </article>)}
        </div>
      </section>
    </div>
  </div>
}
