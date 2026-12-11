'use client'
import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, ExternalLink, Loader2, Mail, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
export function AccountConnections({ workspaceId, area }: { workspaceId: string | null; area: 'email' | 'calendar' }) {
  const [connected, setConnected] = useState<boolean | null>(null)
  const [email, setEmail] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    if (!workspaceId) { setConnected(false); return }
    try {
      const r = await fetch(`/api/integrations/google?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const b = await r.json().catch(() => ({}))
      setConnected(b.status === 'connected'); setEmail(b.email ?? null)
    } catch { setConnected(false) }
  }, [workspaceId])
  useEffect(() => { void load() }, [load])
  const Icon = area === 'calendar' ? CalendarDays : Mail
  return <section className="rounded-lg border border-border bg-card p-5">
    <div className="flex items-start gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-sky-500 to-orange-700 text-white shadow-md"><Icon className="size-4" /></span>
      <div><h3 className="font-semibold">{area === 'calendar' ? 'Your Google calendar' : 'Your Google account'}</h3>
      <p className="mt-1 text-sm text-muted-foreground">Connect your own Google account — one sign-in powers Calendar, Drive and Gmail sending. Access is private to your user and workspace.</p></div>
    </div>
    {!workspaceId && <p className="mt-4 text-sm text-muted-foreground">Select or create a workspace to connect Google.</p>}
    <article className="mt-4 rounded-xl border border-blue-200 bg-gradient-to-br from-blue-50 via-white to-emerald-50 p-4 dark:border-blue-950 dark:from-blue-950/30 dark:via-card dark:to-emerald-950/20">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3"><span className="grid size-10 place-items-center rounded-xl bg-white text-sm font-bold text-blue-600 ring-1 ring-blue-100 dark:bg-card">G</span>
        <div><p className="font-semibold">Google</p><p className="mt-1 text-xs text-muted-foreground">{connected && email ? email : 'Calendar events, Drive files and sending from your Gmail'}</p></div></div>
        {connected ? <span className="inline-flex items-center gap-1 text-xs font-medium text-primary"><CheckCircle2 className="size-3.5" />Connected</span> : <span className="text-xs text-muted-foreground">{connected === null ? 'Checking…' : 'Not connected'}</span>}
      </div>
      <div className="mt-4 flex gap-2">
        <a href={workspaceId ? `/api/integrations/google/connect?workspaceId=${encodeURIComponent(workspaceId)}` : '#'} aria-disabled={!workspaceId} className={`inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 ${!workspaceId ? 'pointer-events-none opacity-50' : ''}`}><ExternalLink className="mr-1 size-4" />{connected ? 'Reconnect Google' : 'Connect Google'}</a>
        {connected && <Button variant="outline" size="sm" disabled={busy} onClick={async () => { if (!workspaceId || !window.confirm('Disconnect Google from this workspace?')) return; setBusy(true); await fetch('/api/integrations/google', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) }); setBusy(false); await load() }}>{busy ? <Loader2 className="animate-spin" /> : <Unplug />}Disconnect</Button>}
      </div>
    </article>
  </section>
}
