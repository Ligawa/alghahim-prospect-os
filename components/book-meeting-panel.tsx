'use client'

import { useEffect, useState } from 'react'
import { CalendarClock, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

/**
 * Book a meeting from a prospect's page (§3.2): uses the signed-in
 * user's own booking page, links the booking to this prospect, puts it
 * on the timeline, and creates the preparation task. Slots come from
 * the public page API so availability/buffer/blocked dates match.
 */

type DaySlots = { date: string; label: string; slots: string[] }

const TYPES = [
  { value: 'product_demo', label: 'Product demo' },
  { value: 'phone_call', label: 'Phone call' },
  { value: 'onboarding_session', label: 'Onboarding session' },
  { value: 'support_session', label: 'Support session' },
]
const inputClass = 'h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground'

export function BookMeetingPanel({
  workspaceId,
  prospectLeadId,
  prospectName,
  prospectEmail,
}: {
  workspaceId: string
  prospectLeadId: string
  prospectName: string
  prospectEmail: string | null
}) {
  const [slug, setSlug] = useState<string | null>(null)
  const [checked, setChecked] = useState(false)
  const [date, setDate] = useState('')
  const [slots, setSlots] = useState<string[]>([])
  const [next, setNext] = useState<DaySlots[]>([])
  const [time, setTime] = useState('')
  const [meetingType, setMeetingType] = useState('product_demo')
  const [name, setName] = useState(prospectName)
  const [email, setEmail] = useState(prospectEmail ?? '')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    fetch(`/api/crm/booking-pages?workspaceId=${workspaceId}`, { cache: 'no-store' })
      .then(async (response) => {
        const body = await response.json().catch(() => null)
        if (response.ok && body?.page?.slug) setSlug(body.page.slug)
      })
      .catch(() => undefined)
      .finally(() => setChecked(true))
  }, [workspaceId])

  async function loadDate(value: string) {
    if (!slug) return
    setDate(value)
    setTime('')
    const response = await fetch(`/api/book/${slug}?date=${value}`, { cache: 'no-store' })
    const body = await response.json().catch(() => null)
    if (response.ok) {
      setSlots(body.slots ?? [])
      setNext(body.next ?? [])
    }
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    setBusy(true); setError(''); setMessage('')
    try {
      const response = await fetch('/api/crm/booking-pages', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, prospectLeadId, date, time, meetingType, name, email }),
      })
      const body = await response.json().catch(() => null)
      if (!response.ok) throw new Error(body?.error ?? 'Meeting could not be booked.')
      setMessage(`Booked for ${date} at ${time} EAT. It is on the prospect timeline with a preparation task${body.emailSent ? ', and the confirmation email was sent' : ''}.`)
      setTime('')
      void loadDate(date)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Meeting could not be booked.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border bg-card p-5 shadow-sm sm:p-6">
      <div className="mb-4 flex items-center gap-3">
        <span className="grid size-10 place-items-center rounded-xl bg-primary/10 text-primary"><CalendarClock className="size-5" /></span>
        <div>
          <h2 className="font-semibold">Book a meeting</h2>
          <p className="text-xs text-muted-foreground">On your booking page, linked to this prospect with a preparation task.</p>
        </div>
      </div>
      {!checked ? (
        <Loader2 className="animate-spin" />
      ) : !slug ? (
        <p className="text-sm text-muted-foreground">
          Create your booking page first under <strong>Meetings</strong> in the CRM sidebar, then book from here.
        </p>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="grid gap-1.5 text-sm font-medium">Type
              <select className={inputClass} value={meetingType} onChange={(event) => setMeetingType(event.target.value)}>
                {TYPES.map((type) => <option key={type.value} value={type.value}>{type.label}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Date
              <input type="date" required className={inputClass} value={date} onChange={(event) => void loadDate(event.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Time (EAT)
              <select required className={inputClass} value={time} onChange={(event) => setTime(event.target.value)}>
                <option value="">{date ? (slots.length ? 'Choose…' : 'No open slots') : 'Pick a date first'}</option>
                {slots.map((slot) => <option key={slot} value={slot}>{slot}</option>)}
              </select>
            </label>
            <label className="grid gap-1.5 text-sm font-medium">Contact name
              <input required className={inputClass} value={name} onChange={(event) => setName(event.target.value)} />
            </label>
            <label className="grid gap-1.5 text-sm font-medium sm:col-span-2">Contact email
              <input required type="email" className={inputClass} value={email} onChange={(event) => setEmail(event.target.value)} />
            </label>
          </div>
          {date && slots.length === 0 && next.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Next available:{' '}
              {next.map((day) => (
                <button key={day.date} type="button" className="mr-2 font-medium text-primary hover:underline" onClick={() => void loadDate(day.date)}>
                  {day.label}
                </button>
              ))}
            </p>
          )}
          {error && <p className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">{error}</p>}
          {message && <p className="rounded-lg bg-primary/10 p-3 text-sm">{message}</p>}
          <div><Button type="submit" disabled={busy || !time}>{busy && <Loader2 className="animate-spin" />} Book meeting</Button></div>
        </form>
      )}
    </section>
  )
}
