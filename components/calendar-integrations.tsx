'use client'

import { useCallback, useEffect, useState } from 'react'
import { Link2, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Feed = { id: string; name: string; enabled: boolean; last_event_count: number | null }

/** iCalendar feed subscriptions (per-user). */
export function CalendarIntegrations({ workspaceId, onNotice, onError }: { workspaceId: string; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [feeds, setFeeds] = useState<Feed[]>([])
  const [feedStatus, setFeedStatus] = useState<string>('ok')
  const [feedMessage, setFeedMessage] = useState<string | null>(null)
  const [feedName, setFeedName] = useState('')
  const [feedUrl, setFeedUrl] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const f = await fetch(`/api/integrations/calendar/ical?workspaceId=${encodeURIComponent(workspaceId)}`).then((r) => r.json())
    setFeeds(f.feeds ?? []); setFeedStatus(f.status ?? 'ok'); setFeedMessage(f.setupMessage ?? null)
  }, [workspaceId])

  useEffect(() => { void load().catch(() => onError('Unable to load calendar integrations.')) }, [load, onError])

  async function act(fn: () => Promise<void>) {
    setBusy(true)
    try { await fn() } catch (r) { onError(r instanceof Error ? r.message : 'Something went wrong.') } finally { setBusy(false) }
  }

  const inputCls = 'rounded-lg border border-border bg-background px-3 py-2 text-sm'
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Integrations</p>
      <h3 className="mt-1 text-lg font-semibold">iCalendar feeds</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Subscribe to any iCal feed, or get your Prospect OS bookings as an iCal feed. Connect Google in Settings for calendar, Drive and Gmail.
        Busy times from connected calendars block your booking-page slots automatically.
      </p>
      <div className="mt-4 flex flex-col gap-5">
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
            <span className="text-xs text-muted-foreground">Paste it into Google or Apple Calendar as a subscribed calendar to see your bookings there. Keep it private.</span>
          </div>
          <p className="text-xs text-muted-foreground">Use the secret iCal address from your calendar settings. Feed URLs are stored encrypted and never shown again.</p>
        </div>
      </div>
    </section>
  )
}
