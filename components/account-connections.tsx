'use client'

import { useCallback, useEffect, useState } from 'react'
import { CalendarDays, CheckCircle2, ExternalLink, Loader2, Mail, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'

type Provider = 'google' | 'microsoft'
type Connection = {
  provider: Provider
  external_email: string
  display_name: string | null
  scopes: string[]
}

const providerNames: Record<Provider, string> = { google: 'Google', microsoft: 'Microsoft' }

export function AccountConnections({ workspaceId, area }: { workspaceId: string | null; area: 'email' | 'calendar' }) {
  const [connections, setConnections] = useState<Connection[]>([])
  const [configured, setConfigured] = useState<Record<Provider, boolean>>({ google: false, microsoft: false })
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState<Provider | null>(null)
  const [error, setError] = useState('')
  const loadConnections = useCallback(async () => {
    if (!workspaceId) {
      setConnections([])
      setLoading(false)
      return
    }
    setLoading(true)
    setError('')
    try {
      const response = await fetch(`/api/email-calendar/connections?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Connected accounts could not be loaded.')
      setConnections(body.connections ?? [])
      setConfigured(body.configured ?? { google: false, microsoft: false })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Connected accounts could not be loaded.')
    } finally {
      setLoading(false)
    }
  }, [workspaceId])

  useEffect(() => { void loadConnections() }, [loadConnections])

  async function disconnect(provider: Provider) {
    if (!workspaceId) return
    setBusy(provider)
    setError('')
    try {
      const response = await fetch(`/api/email-calendar/connections/${provider}?workspaceId=${encodeURIComponent(workspaceId)}`, { method: 'DELETE' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Account could not be disconnected.')
      await loadConnections()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Account could not be disconnected.')
    } finally {
      setBusy(null)
    }
  }

  const Icon = area === 'calendar' ? CalendarDays : Mail
  return <section className="rounded-lg border border-border bg-card p-5">
    <div className="flex items-start gap-3">
      <span className={`grid size-10 shrink-0 place-items-center rounded-xl ${area === 'calendar' ? 'bg-gradient-to-br from-sky-500 to-indigo-600 text-white shadow-md shadow-sky-500/20' : 'bg-gradient-to-br from-emerald-500 to-teal-600 text-white shadow-md shadow-emerald-500/20'}`}><Icon className="size-4" /></span>
      <div><h3 className="font-semibold">{area === 'calendar' ? 'Your calendar accounts' : 'Your email accounts'}</h3><p className="mt-1 text-sm text-muted-foreground">Connect your own Google or Outlook account. Access is private to your user and workspace.</p></div>
    </div>
    {error && <p role="alert" className="mt-4 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>}
    {!workspaceId && <p className="mt-4 text-sm text-muted-foreground">Select or create a workspace to connect an account.</p>}
    <div className="mt-4 grid gap-3 md:grid-cols-2">
      {(['google', 'microsoft'] as const).map((provider) => {
        const connection = connections.find((item) => item.provider === provider)
        const scopes = provider === 'google' ? 'Send Gmail messages and manage calendar events' : 'Send Outlook mail and manage calendar events'
        return <article key={provider} className={`relative overflow-hidden rounded-xl border p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${provider === 'google' ? 'border-blue-200 bg-gradient-to-br from-blue-50 via-white to-emerald-50 dark:border-blue-950 dark:from-blue-950/30 dark:via-card dark:to-emerald-950/20' : 'border-indigo-200 bg-gradient-to-br from-indigo-50 via-white to-sky-50 dark:border-indigo-950 dark:from-indigo-950/30 dark:via-card dark:to-sky-950/20'}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className={`grid size-10 shrink-0 place-items-center rounded-xl text-sm font-bold shadow-sm ${provider === 'google' ? 'bg-white text-blue-600 ring-1 ring-blue-100 dark:bg-slate-900 dark:ring-blue-900' : 'bg-indigo-600 text-white'}`}>{provider === 'google' ? 'G' : 'O'}</span>
              <div className="min-w-0"><p className="font-semibold">{provider === 'microsoft' ? 'Outlook' : providerNames[provider]}</p><p className="mt-1 text-xs text-muted-foreground">{connection ? connection.external_email : scopes}</p></div>
            </div>
            {connection ? <span className="inline-flex items-center gap-1 text-xs font-medium text-primary"><CheckCircle2 className="size-3.5" />Connected</span> : <span className="text-xs text-muted-foreground">{configured[provider] ? 'Not connected' : 'Setup required'}</span>}
          </div>
          {!configured[provider] && !connection && <p className="mt-3 break-all text-[11px] leading-5 text-muted-foreground">Set {provider === 'google' ? 'GOOGLE_OAUTH_CLIENT_ID and GOOGLE_OAUTH_CLIENT_SECRET' : 'MICROSOFT_OAUTH_CLIENT_ID and MICROSOFT_OAUTH_CLIENT_SECRET'} and add this callback: {typeof window !== 'undefined' ? `${window.location.origin}/api/email-calendar/callback/${provider}` : `/api/email-calendar/callback/${provider}`}</p>}
          <div className="mt-4">
            {connection
              ? <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void disconnect(provider)}>{busy === provider ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Unplug data-icon="inline-start" />}Disconnect</Button>
              : <Button size="sm" disabled={!workspaceId || !configured[provider] || loading} onClick={() => { setBusy(provider); window.location.assign(`/api/email-calendar/connect/${provider}?workspaceId=${encodeURIComponent(workspaceId!)}`) }}>
                  {loading ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <ExternalLink data-icon="inline-start" />}Connect {providerNames[provider]}
                </Button>}
          </div>
        </article>
      })}
    </div>
    <p className="mt-4 text-xs leading-5 text-muted-foreground">{area === 'calendar'
      ? 'This currently links your account for calendar access. Calendar events shown here remain CRM workspace events until provider sync is enabled.'
      : 'Connecting grants the listed mail and calendar scopes. Draft delivery remains manual until you authorize sending from the connected account.'}</p>
  </section>
}
