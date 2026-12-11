'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, Link2, Loader2, Trash2, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'

type OutlookStatus = {
  status: 'setup_required' | 'migration_required' | 'not_connected' | 'connected' | 'expired'
  setupMessage: string | null
  displayName: string | null
  email: string | null
  redirectUri: string
}
type Feed = { id: string; name: string; enabled: boolean; last_event_count: number | null }
type EventRow = { id: string; title: string; start?: string }

/** Outlook Calendar OAuth + iCal feed subscriptions (per-user). */
export function CalendarIntegrations({ workspaceId, onNotice, onError }: { workspaceId: string; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [outlook, setOutlook] = useState<OutlookStatus | null>(null)
  const [feeds, setFeeds] = useState<Feed[]>([])
  const [feedStatus, setFeedStatus] = useState<string>('ok')
  const [feedMessage, setFeedMessage] = useState<string | null>(null)
  const [events, setEvents] = useState<EventRow[] | null>(null)
  const [feedName, setFeedName] = useState('')
  const [feedUrl, setFeedUrl] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const [o, f] = await Promise.all([
      fetch(`/api/integrations/outlook?workspaceId=${encodeURIComponent(workspaceId)}`).then((r) => r.json()),
      fetch(`/api/integrations/calendar/ical?workspaceId=${encodeURIComponent(workspaceId)}`).then((r) => r.json()),
    ])
    setOutlook(o); setFeeds(f.feeds ?? []); setFeedStatus(f.status ?? 'ok'); setFeedMessage(f.setupMessage ?? null)
  }, [workspaceId])

  useEffect(() => { void load().catch(() => onError('Unable to load calendar integrations.')) }, [load, onError])

  async function act(fn: () => Promise<void>) {
    setBusy(true)
    try { await fn() } catch (r) { onError(r instanceof Error ? r.message : 'Something went wrong.') } finally { setBusy(false) }
  }

  const connected = outlook?.status === 'connected'
  const inputCls = 'rounded-lg border border-border bg-background px-3 py-2 text-sm'
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Integrations</p>
      <h3 className="mt-1 text-lg font-semibold">Microsoft (Outlook) &amp; iCalendar feeds</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Connect your own Microsoft account for Outlook calendar and mail sending, subscribe to any iCal feed, or get your Prospect OS bookings as an iCal feed.
        Busy times from connected calendars block your booking-page slots automatically.
      </p>
      <div className="mt-4 flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          {!outlook ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading Outlook status…</p> : (
            <>
              {(outlook.status === 'setup_required' || outlook.status === 'migration_required') && (
                <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                  {outlook.setupMessage} Redirect URL to register in Microsoft Entra: <span className="font-mono text-xs">{outlook.redirectUri}</span>
                </p>
              )}
              {connected && <p className="flex items-center gap-2 rounded-xl bg-muted/60 p-4 text-sm"><CheckCircle2 className="size-4 text-primary" />Outlook connected as <strong>{outlook.displayName}</strong>{outlook.email ? ` (${outlook.email})` : ''}</p>}
              {outlook.status === 'not_connected' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">Microsoft not connected yet.</p>}
              {outlook.status === 'expired' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-destructive">Your Outlook connection has expired. Reconnect to continue.</p>}
              <div className="flex flex-wrap gap-2">
                {outlook.status !== 'setup_required' && outlook.status !== 'migration_required' && (
                  <a href={`/api/integrations/microsoft/connect?workspaceId=${encodeURIComponent(workspaceId)}`} className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                    {connected || outlook.status === 'expired' ? 'Reconnect Microsoft' : 'Connect Microsoft'}
                  </a>
                )}
                {connected && <>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => {
                    const response = await fetch(`/api/integrations/outlook/calendar?workspaceId=${encodeURIComponent(workspaceId)}`)
                    const body = await response.json()
                    if (!response.ok) throw new Error(body.error ?? 'Unable to load events.')
                    setEvents(body.events)
                  })}><CalendarDays />Upcoming events</Button>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => {
                    if (!window.confirm('Disconnect your Outlook Calendar from this workspace?')) return
                    await fetch('/api/integrations/outlook', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) })
                    onNotice('Outlook Calendar disconnected.'); setEvents(null); await load()
                  })}><Unplug />Disconnect</Button>
                </>}
              </div>
              {events && (events.length
                ? <ul className="flex flex-col gap-1 text-sm">{events.slice(0, 10).map((e) => (
                    <li key={e.id} className="rounded-lg bg-muted/60 px-3 py-2"><strong>{e.title}</strong>{e.start ? ` · ${new Date(e.start).toLocaleString()}` : ''}</li>))}</ul>
                : <p className="text-sm text-muted-foreground">No upcoming Outlook events in the next 14 days.</p>)}
            </>
          )}
        </div>
        <div className="flex flex-col gap-3">
          <label className="text-sm font-medium">Subscribe to an iCal feed</label>
          {feedStatus === 'migration_required' && feedMessage && (
            <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{feedMessage}</p>
          )}
          {feeds.length > 0 && (
            <ul className="flex flex-col gap-1 text-sm">
              {feeds.map((feed) => (
                <li key={feed.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/60 px-3 py-2">
                  <span><strong>{feed.name}</strong>{feed.last_event_count != null ? ` · ${feed.last_event_count} events` : ''}</span>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => {
                    await fetch('/api/integrations/calendar/ical', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, feedId: feed.id }) })
                    onNotice('Calendar feed removed.'); await load()
                  })}><Trash2 />Remove</Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex flex-wrap gap-2">
            <input aria-label="Feed name" value={feedName} onChange={(e) => setFeedName(e.target.value)} placeholder="Feed name (e.g. My Google Calendar)" className={inputCls} />
            <input aria-label="Feed URL" value={feedUrl} onChange={(e) => setFeedUrl(e.target.value)} placeholder="https://…/basic.ics" className={`${inputCls} min-w-64 flex-1`} />
            <Button type="button" disabled={busy || !feedUrl.trim()} onClick={() => void act(async () => {
              const response = await fetch('/api/integrations/calendar/ical', {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ workspaceId, name: feedName, url: feedUrl }),
              })
              const body = await response.json()
              if (!response.ok) throw new Error(body.error ?? 'Unable to add feed.')
              setFeedName(''); setFeedUrl(''); onNotice('Calendar feed subscribed. Busy times now block your booking slots.'); await load()
            })}><Link2 />Subscribe</Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => {
              const response = await fetch('/api/integrations/calendar/ical/export', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) })
              const body = await response.json()
              if (!response.ok) throw new Error(body.error ?? 'Unable to create calendar link.')
              await navigator.clipboard.writeText(body.url).catch(() => {})
              onNotice(`Your private iCal subscribe link (copied): ${body.url}`)
            })}>Copy my Prospect OS iCal link</Button>
            <span className="text-xs text-muted-foreground">Paste it into Google, Outlook or Apple Calendar as a subscribed calendar to see your bookings there. Keep it private.</span>
          </div>
          <p className="text-xs text-muted-foreground">Use the secret iCal address from your calendar settings. Feed URLs are stored encrypted and never shown again.</p>
        </div>
      </div>
    </section>
  )
}
