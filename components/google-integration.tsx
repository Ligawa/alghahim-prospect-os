'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, FolderOpen, Loader2, Mail, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Status = {
  status: 'setup_required' | 'migration_required' | 'not_connected' | 'connected' | 'expired'
  setupMessage: string | null
  displayName: string | null
  email: string | null
  redirectUri: string
  gmailReceiving?: { status: string; message: string }
}
type EventRow = { id: string; title: string; start?: string; end?: string; htmlLink?: string | null }
type FileRow = { id: string; name: string; modifiedTime?: string; webViewLink?: string | null }

export function GoogleIntegration({ workspaceId, onNotice, onError }: { workspaceId: string; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [data, setData] = useState<Status | null>(null)
  const [busy, setBusy] = useState(false)
  const [events, setEvents] = useState<EventRow[] | null>(null)
  const [files, setFiles] = useState<FileRow[] | null>(null)
  const [eventTitle, setEventTitle] = useState('')
  const [eventStart, setEventStart] = useState('')
  const [eventEnd, setEventEnd] = useState('')
  const [eventConfirmed, setEventConfirmed] = useState(false)
  const [mailTo, setMailTo] = useState('')
  const [mailSubject, setMailSubject] = useState('')
  const [mailText, setMailText] = useState('')
  const [mailConfirmed, setMailConfirmed] = useState(false)

  const load = useCallback(async () => {
    const response = await fetch(`/api/integrations/google?workspaceId=${encodeURIComponent(workspaceId)}`)
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? 'Unable to load Google status.')
    setData(body)
  }, [workspaceId])

  useEffect(() => { void load().catch((r) => onError(r instanceof Error ? r.message : 'Unable to load Google status.')) }, [load, onError])

  async function act(fn: () => Promise<void>) {
    setBusy(true)
    try { await fn() } catch (r) { onError(r instanceof Error ? r.message : 'Something went wrong.') } finally { setBusy(false) }
  }
  const post = async (path: string, payload: Record<string, unknown>) => {
    const response = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, ...payload }) })
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? 'Request failed.')
    return body
  }
  const get = async (path: string) => {
    const response = await fetch(`${path}?workspaceId=${encodeURIComponent(workspaceId)}`)
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? 'Request failed.')
    return body
  }

  const connected = data?.status === 'connected'
  const inputCls = 'rounded-lg border border-border bg-background px-3 py-2 text-sm'
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Integrations</p>
      <h3 className="mt-1 text-lg font-semibold">Google — Calendar, Drive &amp; Gmail send</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
        Connect your own Google account: your calendar blocks booking-page slots and shows upcoming events,
        Drive shows files Prospect OS created or opened, and Gmail can send as you. Prospect OS cannot read your inbox.
        Each team member connects their own account; tokens stay encrypted on the server.
      </p>
      {!data ? <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading Google status…</p> : (
        <div className="mt-4 flex flex-col gap-4">
          {(data.status === 'setup_required' || data.status === 'migration_required') && (
            <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              {data.setupMessage} Redirect URL to register in Google Cloud: <span className="font-mono text-xs">{data.redirectUri}</span>
            </p>
          )}
          {connected && <p className="flex items-center gap-2 rounded-xl bg-muted/60 p-4 text-sm"><CheckCircle2 className="size-4 text-primary" />Connected as <strong>{data.displayName}</strong>{data.email ? ` (${data.email})` : ''}</p>}
          {data.status === 'expired' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-destructive">Your Google connection has expired. Reconnect to continue.</p>}
          {data.status === 'not_connected' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">Not connected yet.</p>}
          <div className="flex flex-wrap gap-2">
            {data.status !== 'setup_required' && data.status !== 'migration_required' && (
              <a href={`/api/integrations/google/connect?workspaceId=${encodeURIComponent(workspaceId)}`} className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                {connected || data.status === 'expired' ? 'Reconnect Google' : 'Connect Google'}
              </a>
            )}
            {connected && <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => {
              if (!window.confirm('Disconnect your Google account from this workspace?')) return
              await fetch('/api/integrations/google', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) })
              onNotice('Google disconnected.'); setEvents(null); setFiles(null); await load()
            })}><Unplug />Disconnect</Button>}
          </div>
          {data.gmailReceiving && <p className="text-sm text-muted-foreground">{data.gmailReceiving.message}</p>}
          {connected && (
            <>
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => setEvents((await get('/api/integrations/google/calendar')).events))}>
                    <CalendarDays />Upcoming events
                  </Button>
                  <Button type="button" variant="outline" disabled={busy} onClick={() => void act(async () => setFiles((await get('/api/integrations/google/drive')).files))}>
                    <FolderOpen />Drive files
                  </Button>
                </div>
                {events && (events.length
                  ? <ul className="flex flex-col gap-1 text-sm">{events.slice(0, 10).map((e) => (
                      <li key={e.id} className="rounded-lg bg-muted/60 px-3 py-2">
                        <strong>{e.title}</strong>{e.start ? ` · ${new Date(e.start).toLocaleString()}` : ''}
                      </li>))}</ul>
                  : <p className="text-sm text-muted-foreground">No upcoming events in the next 14 days.</p>)}
                {files && (files.length
                  ? <ul className="flex flex-col gap-1 text-sm">{files.slice(0, 10).map((f) => (
                      <li key={f.id} className="rounded-lg bg-muted/60 px-3 py-2">
                        {f.webViewLink ? <a className="underline" href={f.webViewLink} target="_blank" rel="noreferrer">{f.name}</a> : f.name}
                      </li>))}</ul>
                  : <p className="text-sm text-muted-foreground">No Drive files created or opened by Prospect OS yet.</p>)}
              </div>
              <div className="flex flex-col gap-3">
                <label className="text-sm font-medium">Create calendar event</label>
                <input aria-label="Event title" value={eventTitle} onChange={(e) => { setEventTitle(e.target.value); setEventConfirmed(false) }} placeholder="Event title" className={inputCls} />
                <div className="flex flex-wrap gap-2">
                  <input aria-label="Event start" type="datetime-local" value={eventStart} onChange={(e) => { setEventStart(e.target.value); setEventConfirmed(false) }} className={inputCls} />
                  <input aria-label="Event end" type="datetime-local" value={eventEnd} onChange={(e) => { setEventEnd(e.target.value); setEventConfirmed(false) }} className={inputCls} />
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={eventConfirmed} onChange={(e) => setEventConfirmed(e.target.checked)} />I confirm this exact event</label>
                  <Button type="button" disabled={busy || !eventTitle.trim() || !eventStart || !eventEnd || !eventConfirmed}
                    onClick={() => void act(async () => {
                      await post('/api/integrations/google/calendar', {
                        title: eventTitle, start: new Date(eventStart).toISOString(),
                        end: new Date(eventEnd).toISOString(), confirmed: eventConfirmed,
                      })
                      setEventTitle(''); setEventConfirmed(false); onNotice('Event created on your Google Calendar.')
                    })}>Create event</Button>
                </div>
              </div>
              <div className="flex flex-col gap-3">
                <label className="text-sm font-medium">Send email from your Gmail</label>
                <input aria-label="Recipient" value={mailTo} onChange={(e) => { setMailTo(e.target.value); setMailConfirmed(false) }} placeholder="Recipient email" className={inputCls} />
                <input aria-label="Subject" value={mailSubject} onChange={(e) => { setMailSubject(e.target.value); setMailConfirmed(false) }} placeholder="Subject" className={inputCls} />
                <textarea aria-label="Email text" value={mailText} onChange={(e) => { setMailText(e.target.value); setMailConfirmed(false) }} rows={4} placeholder="Write your email." className={inputCls} />
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={mailConfirmed} onChange={(e) => setMailConfirmed(e.target.checked)} />I confirm this exact email</label>
                  <Button type="button" disabled={busy || !mailTo.trim() || !mailSubject.trim() || !mailText.trim() || !mailConfirmed}
                    onClick={() => void act(async () => {
                      await post('/api/integrations/google/gmail/send', { to: mailTo, subject: mailSubject, text: mailText, confirmed: mailConfirmed })
                      setMailSubject(''); setMailText(''); setMailConfirmed(false); onNotice('Email sent from your Gmail.')
                    })}>{busy ? <Loader2 className="animate-spin" /> : <Mail />}Send email</Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </section>
  )
}
