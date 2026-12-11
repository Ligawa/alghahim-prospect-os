'use client'

import { use, useCallback, useEffect, useState } from 'react'
import { CalendarCheck, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Public per-user booking page (§3.2): /book/<slug>, no sign-in.
 * Shows the owner's available slots (2-hour lead, 30-day window,
 * Africa/Nairobi) and books through /api/book/<slug>.
 */

type DaySlots = { date: string; label: string; slots: string[] }
type PageData = {
  title: string
  durationMinutes: number
  types: { value: string; label: string }[]
  today?: string
  next: DaySlots[]
}

const inputClass = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground'

export default function PublicBookingPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = use(params)
  const [page, setPage] = useState<PageData | null>(null)
  const [loadError, setLoadError] = useState('')
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<string[]>([])
  const [next, setNext] = useState<DaySlots[]>([])
  const [time, setTime] = useState('')
  const [form, setForm] = useState({ name: '', email: '', phone: '', company: '', meetingType: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [booked, setBooked] = useState<{ typeLabel: string; date: string; time: string; emailSent: boolean } | null>(null)

  const loadDate = useCallback(async (value: string) => {
    setDate(value)
    setTime('')
    const response = await fetch(`/api/book/${slug}?date=${value}`, { cache: 'no-store' })
    const body = await response.json().catch(() => null)
    if (!response.ok) {
      setError(body?.error ?? 'Slots could not be loaded.')
      return
    }
    setSlots(body.slots ?? [])
    setNext(body.next ?? [])
  }, [slug])

  useEffect(() => {
    fetch(`/api/book/${slug}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => null)
        if (!response.ok) throw new Error(body?.error ?? 'This booking page is not available.')
        setPage(body)
        setForm((current) => ({ ...current, meetingType: body.types?.[0]?.value ?? '' }))
        setNext(body.next ?? [])
        if (body.next?.[0]) void loadDate(body.next[0].date)
      })
      .catch((reason) => setLoadError(reason instanceof Error ? reason.message : 'This booking page is not available.'))
  }, [slug, loadDate])

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    if (busy || booked) return
    if (!date || !time) {
      setError('Choose a date and time first.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const response = await fetch(`/api/book/${slug}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...form, date, time }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) {
        setError(body?.error ?? 'The booking could not be saved.')
        if (Array.isArray(body?.slots)) setSlots(body.slots)
        return
      }
      // Show the confirmation even if the response body is incomplete:
      // the booking is saved server-side at this point, and leaving the
      // form up invites a second click that only earns "That time is
      // not available" (Phase 3 live test, 11 Dec 2026).
      const typeLabel = typeof body?.typeLabel === 'string' && body.typeLabel
        ? body.typeLabel
        : page?.types.find((type) => type.value === form.meetingType)?.label ?? 'Meeting'
      setBooked({
        typeLabel,
        date: typeof body?.date === 'string' && body.date ? body.date : date,
        time: typeof body?.time === 'string' && body.time ? body.time : time,
        emailSent: body?.emailSent === true,
      })
    } finally {
      setBusy(false)
    }
  }

  if (loadError) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center px-4">
        <section className="w-full rounded-2xl border bg-card p-8 text-center shadow-sm">
          <h1 className="text-xl font-semibold">Booking page not available</h1>
          <p className="mt-2 text-sm text-muted-foreground">{loadError}</p>
        </section>
      </main>
    )
  }
  if (!page) {
    return <main className="flex min-h-screen items-center justify-center"><Loader2 className="size-6 animate-spin" /></main>
  }
  if (booked) {
    return (
      <main className="mx-auto flex min-h-screen max-w-xl items-center px-4">
        <section className="w-full rounded-2xl border bg-card p-8 text-center shadow-sm">
          <CalendarCheck className="mx-auto size-10 text-primary" />
          <h1 className="mt-4 text-xl font-semibold">Your {booked.typeLabel.toLowerCase()} is confirmed</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {booked.date} at {booked.time} East Africa Time ({page.durationMinutes} minutes).
            {booked.emailSent
              ? ' A confirmation email with a calendar invite is on its way to your inbox.'
              : ' Your booking is saved — please keep this date and time noted.'}
          </p>
        </section>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <section className="rounded-2xl border bg-card p-6 shadow-sm sm:p-8">
        <h1 className="text-2xl font-semibold tracking-tight">{page.title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Choose a time ({page.durationMinutes} minutes, East Africa Time). Bookings need at least 2 hours&apos; notice.
        </p>
        <form onSubmit={submit} className="mt-6 grid gap-4">
          <label className="grid gap-1.5 text-sm font-medium">
            Meeting type
            <select className={inputClass} value={form.meetingType} onChange={(event) => setForm({ ...form, meetingType: event.target.value })}>
              {page.types.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
            </select>
          </label>
          <label className="grid gap-1.5 text-sm font-medium">
            Date
            <input type="date" className={inputClass} value={date} min={page.today} onChange={(event) => void loadDate(event.target.value)} />
          </label>
          {slots.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {slots.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  onClick={() => setTime(slot)}
                  aria-pressed={time === slot}
                  className={`rounded-lg border px-3 py-2 text-sm transition ${time === slot ? 'border-primary bg-primary text-primary-foreground' : 'hover:bg-muted'}`}
                >
                  {slot}
                </button>
              ))}
            </div>
          ) : (
            <div className="rounded-lg bg-muted/60 p-3 text-sm text-muted-foreground">
              No open slots on this date.
              {next.length > 0 && (
                <span className="mt-1 block">
                  Next available:{' '}
                  {next.map((day) => (
                    <button key={day.date} type="button" className="mr-2 font-medium text-primary hover:underline" onClick={() => void loadDate(day.date)}>
                      {day.label}
                    </button>
                  ))}
                </span>
              )}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="grid gap-1.5 text-sm font-medium">
              Your name
              <input required className={inputClass} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Email address
              <input required type="email" className={inputClass} value={form.email} onChange={(event) => setForm({ ...form, email: event.target.value })} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Phone (optional)
              <input className={inputClass} value={form.phone} onChange={(event) => setForm({ ...form, phone: event.target.value })} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">
              Company (optional)
              <input className={inputClass} value={form.company} onChange={(event) => setForm({ ...form, company: event.target.value })} />
            </label>
          </div>
          {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          <Button type="submit" disabled={busy || !time}>
            {busy ? <Loader2 className="animate-spin" /> : <CalendarCheck />}
            Book {time ? `${date} at ${time}` : 'meeting'}
          </Button>
        </form>
      </section>
    </main>
  )
}
