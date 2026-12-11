'use client'

import { useCallback, useEffect, useState } from 'react'
import { CheckCircle2, Loader2, Send, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Status = {
  status: 'setup_required' | 'migration_required' | 'not_connected' | 'connected' | 'expired'
  setupMessage: string | null
  displayName: string | null
  email: string | null
  tokenExpiresAt: string | null
  companyPage: { status: 'setup_required'; message: string }
  redirectUri: string
}

export function LinkedInIntegration({ workspaceId, onNotice, onError }: { workspaceId: string; onNotice: (m: string) => void; onError: (m: string) => void }) {
  const [data, setData] = useState<Status | null>(null)
  const [text, setText] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const response = await fetch(`/api/integrations/linkedin?workspaceId=${encodeURIComponent(workspaceId)}`)
    const body = await response.json()
    if (!response.ok) throw new Error(body.error ?? 'Unable to load LinkedIn status.')
    setData(body)
  }, [workspaceId])

  useEffect(() => { void load().catch((r) => onError(r instanceof Error ? r.message : 'Unable to load LinkedIn status.')) }, [load, onError])

  async function disconnect() {
    if (!window.confirm('Disconnect your LinkedIn from this workspace?')) return
    setBusy(true)
    try {
      const response = await fetch('/api/integrations/linkedin', { method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Unable to disconnect.')
      onNotice('LinkedIn disconnected.')
      await load()
    } catch (r) { onError(r instanceof Error ? r.message : 'Unable to disconnect.') } finally { setBusy(false) }
  }

  async function publish() {
    setBusy(true)
    try {
      const response = await fetch('/api/integrations/linkedin/post', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId, text, confirmed, target: 'member' }) })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Unable to publish.')
      setText(''); setConfirmed(false)
      onNotice('Your post is live on your personal LinkedIn profile.')
    } catch (r) { onError(r instanceof Error ? r.message : 'Unable to publish.') } finally { setBusy(false) }
  }

  const connected = data?.status === 'connected'
  return (
    <section className="rounded-2xl border border-border bg-card p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.12em] text-primary">Integrations</p>
      <h3 className="mt-1 text-lg font-semibold">LinkedIn — your personal profile</h3>
      <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Connect your own LinkedIn to publish as yourself. Each team member connects their own account; tokens stay encrypted on the server. No scraping, no automated outreach.</p>
      {!data ? <p className="mt-4 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading LinkedIn status…</p> : (
        <div className="mt-4 flex flex-col gap-4">
          {data.status === 'setup_required' && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{data.setupMessage} Redirect URL to register in the LinkedIn app: <span className="font-mono text-xs">{data.redirectUri}</span></p>}
          {data.status === 'migration_required' && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">{data.setupMessage}</p>}
          {connected && <p className="flex items-center gap-2 rounded-xl bg-muted/60 p-4 text-sm"><CheckCircle2 className="size-4 text-primary" />Connected as <strong>{data.displayName}</strong>{data.email ? ` (${data.email})` : ''}{data.tokenExpiresAt ? ` · active until ${new Date(data.tokenExpiresAt).toLocaleDateString()}` : ''}</p>}
          {data.status === 'expired' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-destructive">Your LinkedIn connection has expired. Reconnect to continue.</p>}
          {data.status === 'not_connected' && <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">Not connected yet.</p>}
          <div className="flex flex-wrap gap-2">
            {data.status !== 'setup_required' && data.status !== 'migration_required' && (
              <a href={`/api/integrations/linkedin/connect?workspaceId=${encodeURIComponent(workspaceId)}`} className="inline-flex h-9 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90">{connected || data.status === 'expired' ? 'Reconnect LinkedIn' : 'Connect LinkedIn'}</a>
            )}
            {connected && <Button type="button" variant="outline" disabled={busy} onClick={() => void disconnect()}><Unplug />Disconnect</Button>}
          </div>
          <p className="text-sm text-muted-foreground">{data.companyPage.message}</p>
          {connected && (
            <div className="flex flex-col gap-3">
              <label htmlFor="linkedin-member-post" className="text-sm font-medium">Post to your personal profile</label>
              <textarea id="linkedin-member-post" value={text} onChange={(e) => { setText(e.target.value); setConfirmed(false) }} rows={5} maxLength={3000} placeholder="Share an insight your prospects care about." className="rounded-lg border border-border bg-background px-3 py-2 text-sm" />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-muted-foreground">{text.length.toLocaleString()} / 3,000</span>
                <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={confirmed} disabled={!text.trim()} onChange={(e) => setConfirmed(e.target.checked)} />I confirm this exact text</label>
                <Button type="button" disabled={busy || !text.trim() || !confirmed} onClick={() => void publish()}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Publish to LinkedIn</Button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  )
}
