'use client'
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Loader2, Send, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
type Alerts = { lead: boolean; booking: boolean; payment: boolean; ticket: boolean }
type Status = { status: string; setupMessage: string | null; warningMessage?: string | null; teamName: string | null; channelId: string | null; channelName: string | null; redirectUri: string; alerts: Alerts; channels: { id: string; name: string; isPrivate: boolean }[] }
const LABELS: [keyof Alerts, string][] = [['lead', 'New lead / prospect'], ['booking', 'New booking'], ['payment', 'Payment received'], ['ticket', 'Support ticket / chat']]
export function SlackIntegration({ workspaceId, onNotice, onError }: { workspaceId: string; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [data, setData] = useState<Status | null>(null); const [busy, setBusy] = useState(false)
  const load = useCallback(async () => {
    const r = await fetch(`/api/integrations/slack?workspaceId=${encodeURIComponent(workspaceId)}`); const b = await r.json()
    if (!r.ok) throw new Error(b.error ?? 'Unable to load Slack status.'); setData(b)
  }, [workspaceId])
  useEffect(() => { void load().catch((r) => onError(r instanceof Error ? r.message : 'Unable to load Slack status.')) }, [load, onError])
  async function save(patch: Record<string, unknown>, notice: string) {
    setBusy(true)
    try { const r = await fetch('/api/integrations/slack', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, ...patch }) }); const b = await r.json(); if (!r.ok) throw new Error(b.error ?? 'Could not save.'); onNotice(notice); await load() }
    catch (r) { onError(r instanceof Error ? r.message : 'Could not save.') } finally { setBusy(false) }
  }
  async function act(path: string, method: string, notice: string) {
    setBusy(true)
    try { const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) }); const b = await r.json(); if (!r.ok) throw new Error(b.error ?? 'Failed.'); onNotice(notice); await load() }
    catch (r) { onError(r instanceof Error ? r.message : 'Failed.') } finally { setBusy(false) }
  }
  const connected = data?.status === 'connected'
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Integrations</p>
      <h3 className="mt-1 text-lg font-semibold">Slack alerts</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Connect your own Slack workspace and choose a channel for new lead, booking, payment and support alerts.</p>
      {!data ? <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading Slack status…</p> : (
        <div className="mt-4 flex flex-col gap-4">
          {(data.status === 'setup_required' || data.status === 'migration_required') && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{data.setupMessage} Redirect URL to register in the Slack app: <span className="font-mono text-xs">{data.redirectUri}</span></p>}
          {data.warningMessage && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{data.warningMessage}</p>}
          {connected && <p className="flex items-center gap-2 rounded-xl bg-muted/60 p-4 text-sm"><CheckCircle2 className="size-4 text-primary" />Connected to <strong>{data.teamName ?? 'Slack'}</strong>{data.channelName ? ` · alerts to #${data.channelName}` : ' · choose an alert channel below'}</p>}
          {data.status === 'not_connected' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">Not connected yet.</p>}
          <div className="flex flex-wrap gap-2">
            {(data.status === 'setup_required' || data.status === 'migration_required')
              ? <Button type="button" disabled title={data.setupMessage ?? 'Slack setup required'}>Connect Slack</Button>
              : <a href={`/api/integrations/slack/connect?workspaceId=${encodeURIComponent(workspaceId)}`} className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">{connected ? 'Reconnect Slack' : 'Connect Slack'}</a>}
            {connected && <Button type="button" variant="outline" disabled={busy || !data.channelId} onClick={() => void act('/api/integrations/slack/test', 'POST', 'Test alert sent to Slack.')}><Send />Send test alert</Button>}
            {connected && <Button type="button" variant="outline" disabled={busy} onClick={() => { if (window.confirm('Disconnect Slack from this workspace?')) void act('/api/integrations/slack', 'DELETE', 'Slack disconnected.') }}><Unplug />Disconnect</Button>}
          </div>
          {connected && <>
            <label className="flex flex-col gap-2 text-sm font-medium">Alert channel
              <select className="h-11 rounded-lg border border-border bg-background px-3 font-normal" value={data.channelId ?? ''} disabled={busy}
                onChange={(e) => { const c = data.channels.find((x) => x.id === e.target.value); if (c) void save({ channelId: c.id, channelName: c.name }, `Slack alerts will go to #${c.name}.`) }}>
                <option value="">Choose a channel…</option>
                {data.channels.map((c) => <option key={c.id} value={c.id}>#{c.name}{c.isPrivate ? ' (private — invite the app first)' : ''}</option>)}
              </select></label>
            <div className="flex flex-wrap gap-4">{LABELS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={data.alerts[key]} disabled={busy}
                onChange={(e) => void save({ alerts: { ...data.alerts, [key]: e.target.checked } }, 'Slack alert preferences saved.')} />{label}</label>))}
            </div>
          </>}
        </div>)}
    </section>
  )
}
