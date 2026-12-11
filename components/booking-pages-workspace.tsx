'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarClock, Copy, Loader2, Save } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Admin UI for §3.2: create/edit your own booking page (title, public
 * link, meeting types, duration, buffer, availability windows, blocked
 * dates) and view/cancel bookings. Public page: /book/<slug>.
 */

type Availability = { windows: Record<string, [string, string][]>; blocked_dates: string[] }
type Page = {
  id: string; slug: string; title: string; meeting_types: string[]
  duration_minutes: number; buffer_minutes: number; availability: Availability; enabled: boolean
}
type Booking = {
  id: string; visitor_name: string; visitor_email: string; meeting_date: string
  meeting_time: string; meeting_type: string; status: string; prospect_lead_id: string | null
}

const TYPES = [
  { value: 'product_demo', label: 'Product demo' },
  { value: 'phone_call', label: 'Phone call' },
  { value: 'onboarding_session', label: 'Onboarding session' },
  { value: 'support_session', label: 'Support session' },
]
const DAYS = [
  { value: 'mon', label: 'Monday' }, { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' }, { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' }, { value: 'sat', label: 'Saturday' },
  { value: 'sun', label: 'Sunday' },
]
const inputClass = 'h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground'

const defaultAvailability = (): Availability => ({
  windows: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map((day) => [day, [['09:00', '17:00']]])),
  blocked_dates: [],
})

export function BookingPagesWorkspace({ workspaceId }: { workspaceId: string | null }) {
  const [page, setPage] = useState<Page | null>(null)
  const [bookings, setBookings] = useState<Booking[]>([])
  const [form, setForm] = useState({
    title: 'Book a meeting', slug: '', meetingTypes: TYPES.map((type) => type.value),
    durationMinutes: 30, bufferMinutes: 0, enabled: true,
  })
  const [availability, setAvailability] = useState<Availability>(defaultAvailability())
  const [blockedText, setBlockedText] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const load = useCallback(async () => {
    if (!workspaceId) return
    setLoading(true)
    try {
      const response = await fetch(`/api/crm/booking-pages?workspaceId=${workspaceId}`, { cache: 'no-store' })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Booking page could not be loaded.')
      setPage(body.page)
      setBookings(body.bookings ?? [])
      if (body.page) {
        setForm({
          title: body.page.title, slug: body.page.slug, meetingTypes: body.page.meeting_types,
          durationMinutes: body.page.duration_minutes, bufferMinutes: body.page.buffer_minutes,
          enabled: body.page.enabled,
        })
        setAvailability(body.page.availability)
        setBlockedText((body.page.availability.blocked_dates ?? []).join('\n'))
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Booking page could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void load() }, [load])

  async function save(event: React.FormEvent) {
    event.preventDefault()
    if (!workspaceId) return
    setBusy(true); setError(''); setMessage('')
    try {
      const response = await fetch('/api/crm/booking-pages', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          workspaceId, ...form,
          availability: {
            windows: availability.windows,
            blocked_dates: blockedText.split(/[\s,]+/).map((date) => date.trim()).filter(Boolean),
          },
        }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Booking page could not be saved.')
      setPage(body.page)
      setMessage(`Saved. Your public booking page is /book/${body.page.slug}`)
      void load()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Booking page could not be saved.')
    } finally {
      setBusy(false)
    }
  }

  async function setBookingStatus(booking: Booking, status: string) {
    if (!workspaceId) return
    const response = await fetch('/api/crm/booking-pages', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ workspaceId, bookingId: booking.id, status }),
    })
    const body = await response.json().catch(() => null)
    if (!response.ok) { setError(body?.error ?? 'Booking could not be updated.'); return }
    setMessage(status === 'cancelled' ? 'Booking cancelled — the slot is open again.' : `Booking marked ${status.replace('_', '-')}.`)
    void load()
  }

  if (!workspaceId) return <p className="p-6 text-sm text-muted-foreground">Select a workspace first.</p>
  if (loading) return <div className="flex justify-center p-10"><Loader2 className="animate-spin" /></div>

  const publicUrl = page ? `${window.location.origin}/book/${page.slug}` : ''

  return (
    <div className="grid gap-6 p-4 sm:p-6">
      <header>
        <h2 className="flex items-center gap-2 text-xl font-semibold"><CalendarClock className="size-5" /> Meeting booking page</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          One public page per user. Visitors book without signing in; bookings link to prospects,
          land on their timeline, and create a preparation task. 2-hour minimum notice, 30-day window.
        </p>
        {page && (
          <p className="mt-2 flex items-center gap-2 text-sm">
            <a className="font-medium text-primary hover:underline" href={publicUrl} target="_blank" rel="noreferrer">{publicUrl}</a>
            <button type="button" aria-label="Copy booking link" onClick={() => void navigator.clipboard.writeText(publicUrl)}>
              <Copy className="size-4" />
            </button>
            {!page.enabled && <span className="rounded-full bg-muted px-2 py-0.5 text-xs">Switched off</span>}
          </p>
        )}
      </header>

      <form onSubmit={save} className="grid gap-4 rounded-2xl border bg-card p-5 shadow-sm">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="grid gap-1.5 text-sm font-medium">Page title
            <input required className={inputClass} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">Public link (/book/…)
            <input required className={inputClass} placeholder="e.g. wilson-demo" value={form.slug}
              onChange={(event) => setForm({ ...form, slug: event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-') })} />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">Meeting length (minutes)
            <input type="number" min={15} max={120} step={15} className={inputClass} value={form.durationMinutes}
              onChange={(event) => setForm({ ...form, durationMinutes: Number(event.target.value) })} />
          </label>
          <label className="grid gap-1.5 text-sm font-medium">Buffer between meetings (minutes)
            <input type="number" min={0} max={240} step={5} className={inputClass} value={form.bufferMinutes}
              onChange={(event) => setForm({ ...form, bufferMinutes: Number(event.target.value) })} />
          </label>
        </div>
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Meeting types offered</legend>
          <div className="flex flex-wrap gap-4">
            {TYPES.map((type) => (
              <label key={type.value} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={form.meetingTypes.includes(type.value)}
                  onChange={(event) => setForm({
                    ...form,
                    meetingTypes: event.target.checked
                      ? [...form.meetingTypes, type.value]
                      : form.meetingTypes.filter((value) => value !== type.value),
                  })} />
                {type.label}
              </label>
            ))}
          </div>
        </fieldset>
        <fieldset className="grid gap-2">
          <legend className="text-sm font-medium">Availability (East Africa Time)</legend>
          {DAYS.map((day) => {
            const window = availability.windows[day.value]?.[0]
            return (
              <div key={day.value} className="flex flex-wrap items-center gap-3 text-sm">
                <label className="flex w-32 items-center gap-2">
                  <input type="checkbox" checked={Boolean(window)}
                    onChange={(event) => {
                      const windows = { ...availability.windows }
                      if (event.target.checked) windows[day.value] = [['09:00', '17:00']]
                      else delete windows[day.value]
                      setAvailability({ ...availability, windows })
                    }} />
                  {day.label}
                </label>
                {window && (
                  <>
                    <input type="time" className={inputClass} value={window[0]}
                      onChange={(event) => setAvailability({ ...availability, windows: { ...availability.windows, [day.value]: [[event.target.value, window[1]]] } })} />
                    <span>to</span>
                    <input type="time" className={inputClass} value={window[1]}
                      onChange={(event) => setAvailability({ ...availability, windows: { ...availability.windows, [day.value]: [[window[0], event.target.value]] } })} />
                  </>
                )}
              </div>
            )
          })}
        </fieldset>
        <label className="grid gap-1.5 text-sm font-medium">Blocked dates (one YYYY-MM-DD per line)
          <textarea className="min-h-16 rounded-lg border border-input bg-background px-3 py-2 text-sm" value={blockedText}
            onChange={(event) => setBlockedText(event.target.value)} placeholder="2026-12-25" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={form.enabled} onChange={(event) => setForm({ ...form, enabled: event.target.checked })} />
          Booking page is live
        </label>
        {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
        {message && <p className="rounded-lg bg-primary/10 p-3 text-sm">{message}</p>}
        <div><Button type="submit" disabled={busy}>{busy ? <Loader2 className="animate-spin" /> : <Save />} {page ? 'Save booking page' : 'Create booking page'}</Button></div>
      </form>

      <section className="rounded-2xl border bg-card p-5 shadow-sm">
        <h3 className="font-semibold">Bookings</h3>
        {bookings.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">No bookings yet. Share your public link to start taking meetings.</p>
        ) : (
          <ul className="mt-3 divide-y">
            {bookings.map((booking) => (
              <li key={booking.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <span className="font-medium">{booking.meeting_date} {String(booking.meeting_time).slice(0, 5)} EAT</span>
                <span>{TYPES.find((type) => type.value === booking.meeting_type)?.label ?? booking.meeting_type}</span>
                <span>{booking.visitor_name} · {booking.visitor_email}</span>
                <span className="rounded-full bg-muted px-2 py-0.5 text-xs capitalize">{booking.status.replace('_', '-')}</span>
                {booking.prospect_lead_id && <span className="text-xs text-muted-foreground">Linked to prospect</span>}
                {booking.status === 'booked' && (
                  <span className="ml-auto flex gap-2">
                    <Button size="sm" variant="outline" onClick={() => void setBookingStatus(booking, 'completed')}>Completed</Button>
                    <Button size="sm" variant="outline" onClick={() => void setBookingStatus(booking, 'no_show')}>No-show</Button>
                    <Button size="sm" variant="destructive" onClick={() => void setBookingStatus(booking, 'cancelled')}>Cancel</Button>
                  </span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}
