'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Copy, ExternalLink, Loader2, Megaphone, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MetaAds, MetaPages } from '@/components/marketing-meta'
import { LinkedInPanel } from '@/components/marketing-linkedin'
import { Card, ErrorNote, LinkedInMark, marketingFetcher, marketingSend } from '@/components/marketing-shared'

type Provider = 'meta' | 'linkedin'
type Connection = { provider: Provider; display_name: string | null; token_expires_at: string | null; scopes: string[]; expired: boolean; created_at: string }
type ConnectionsData = { canManage: boolean; connections: Partial<Record<Provider, Connection>>; providers: Record<Provider, { configured: boolean; redirectUri: string; scopes: string[] }> }
type Tab = 'connections' | 'pages' | 'ads' | 'linkedin'

const providerInfo: Record<Provider, { name: string; description: string }> = {
  meta: { name: 'Facebook & Meta', description: 'Manage your Facebook Pages, publish posts, run Meta ad campaigns and see performance in one place.' },
  linkedin: { name: 'LinkedIn', description: 'Connect your LinkedIn profile to publish updates to your professional network.' },
}

function MetaMark() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="currentColor"><path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 0 0 8.44-9.9c0-5.53-4.5-10.02-10-10.02Z" /></svg>
}

export function MarketingWorkspace({ workspaceId, returnStatus }: { workspaceId: string | null; returnStatus: { status: string; provider: string; detail: string } | null }) {
  const [tab, setTab] = useState<Tab>('connections')
  const [busy, setBusy] = useState<Provider | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [copied, setCopied] = useState<Provider | null>(null)
  const [pending, setPending] = useState<{ provider: Provider; url: string } | null>(null)
  const { data, error: loadError, isLoading, mutate } = useSWR<ConnectionsData>(workspaceId ? `/api/marketing/connections?workspaceId=${workspaceId}` : null, marketingFetcher, { revalidateOnFocus: true })

  async function connect(provider: Provider) {
    if (!workspaceId) return
    setBusy(provider)
    setError(null)
    setPending(null)
    const inFrame = window.self !== window.top
    const popup = inFrame ? window.open('', '_blank') : null
    if (popup) popup.opener = null
    try {
      const { url } = await marketingSend('/api/marketing/connections', 'POST', { workspaceId, provider })
      if (!inFrame) window.location.href = url
      else if (popup && !popup.closed) popup.location.href = url
      else setPending({ provider, url })
    } catch (reason) {
      popup?.close()
      setError(reason)
    } finally {
      setBusy(null)
    }
  }

  async function disconnect(provider: Provider) {
    if (!workspaceId || !window.confirm(`Disconnect ${providerInfo[provider].name}? Scheduled actions will stop and you can reconnect at any time.`)) return
    setBusy(provider)
    setError(null)
    try {
      await marketingSend(`/api/marketing/connections?workspaceId=${workspaceId}&provider=${provider}`, 'DELETE')
      await mutate()
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(null)
    }
  }

  const copy = async (provider: Provider, value: string) => {
    await navigator.clipboard.writeText(value)
    setCopied(provider)
    setTimeout(() => setCopied(null), 1500)
  }

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Select a workspace to manage marketing accounts.</p>

  const metaConnected = Boolean(data?.connections.meta)
  const linkedinConnected = Boolean(data?.connections.linkedin)
  const tabs: { key: Tab; label: string; needs?: boolean }[] = [
    { key: 'connections', label: 'Connections' },
    { key: 'pages', label: 'Facebook Pages', needs: metaConnected },
    { key: 'ads', label: 'Meta Ads', needs: metaConnected },
    { key: 'linkedin', label: 'LinkedIn', needs: linkedinConnected },
  ]
  const canManage = Boolean(data?.canManage)

  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-1">
        <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">Marketing</p>
        <h1 className="text-2xl font-semibold">Marketing tools</h1>
        <p className="max-w-2xl text-sm text-muted-foreground">Connect your social accounts, publish content, run Meta ads and track results next to your prospecting.</p>
      </header>

      {returnStatus?.status === 'connected' && <p role="status" className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">{providerInfo[returnStatus.provider as Provider]?.name ?? 'Account'} connected successfully.</p>}
      {returnStatus?.status === 'error' && <ErrorNote error={new Error(returnStatus.detail || 'The connection could not be completed.')} />}

      <nav aria-label="Marketing sections" className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">
        {tabs.map(({ key, label, needs }) => (
          <button key={key} onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined} disabled={needs === false} title={needs === false ? 'Connect this account first' : undefined} className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${tab === key ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
        ))}
      </nav>

      {isLoading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading connections</p>}
      {loadError && <ErrorNote error={loadError} />}
      <ErrorNote error={error} />
      {pending && (
        <div role="status" className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-3 text-sm">
          <span className="min-w-0 flex-1">Your browser blocked the sign-in window. Continue in a new tab to finish connecting {providerInfo[pending.provider].name}.</span>
          <a href={pending.url} target="_blank" rel="noopener noreferrer" onClick={() => setPending(null)} className="inline-flex items-center gap-1 font-medium underline underline-offset-2">Continue to {providerInfo[pending.provider].name}<ExternalLink className="size-3.5" /></a>
        </div>
      )}

      {data && tab === 'connections' && (
        <div className="grid gap-5 lg:grid-cols-2">
          {(['meta', 'linkedin'] as Provider[]).map((provider) => {
            const connection = data.connections[provider]
            const config = data.providers[provider]
            return (
              <Card key={provider} title={providerInfo[provider].name} description={providerInfo[provider].description} action={<span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">{provider === 'meta' ? <MetaMark /> : <LinkedInMark />}</span>}>
                <div className="flex flex-col gap-4">
                  {connection ? (
                    <div className="flex flex-col gap-1 rounded-xl bg-muted/60 p-4 text-sm">
                      <p className="font-medium">{connection.display_name ?? 'Connected account'}</p>
                      <p className={connection.expired ? 'text-destructive' : 'text-muted-foreground'}>{connection.expired ? 'Connection expired. Reconnect to continue.' : connection.token_expires_at ? `Active until ${new Date(connection.token_expires_at).toLocaleDateString()}` : 'Connected'}</p>
                    </div>
                  ) : <p className="text-sm text-muted-foreground">Not connected.</p>}
                  {!config.configured && <p className="text-sm text-destructive">This integration is not configured on the platform yet.</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => connect(provider)} disabled={busy === provider || !canManage || !config.configured}>{busy === provider ? <Loader2 className="animate-spin" /> : provider === 'meta' ? <Megaphone /> : <LinkedInMark className="size-4" />}{connection ? 'Reconnect' : `Connect ${providerInfo[provider].name}`}</Button>
                    {connection && <Button variant="outline" onClick={() => disconnect(provider)} disabled={busy === provider || !canManage}><Unplug />Disconnect</Button>}
                    {connection && <Button variant="ghost" onClick={() => setTab(provider === 'meta' ? 'pages' : 'linkedin')}>Open</Button>}
                  </div>
                  {!canManage && <p className="text-sm text-muted-foreground">Only the Workspace Owner/Admin can connect or disconnect accounts.</p>}
                  <details open={!connection} className="rounded-xl border border-border px-4 py-3 text-sm">
                    <summary className="cursor-pointer font-medium">App setup details</summary>
                    <div className="mt-3 flex flex-col gap-3">
                      <p className="text-muted-foreground">Add this exact URL as an allowed redirect (OAuth redirect URI) in your {provider === 'meta' ? 'Meta app: Facebook Login settings' : 'LinkedIn app: Auth settings'}.</p>
                      <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-muted px-3 py-2 text-xs">{config.redirectUri}</code><Button size="icon" variant="outline" onClick={() => copy(provider, config.redirectUri)} aria-label="Copy redirect URL"><Copy /></Button></div>
                      {copied === provider && <p className="text-xs text-primary">Copied</p>}
                      <p className="text-muted-foreground">Permissions requested: {config.scopes.join(', ')}.</p>
                      <a href={provider === 'meta' ? 'https://developers.facebook.com/apps' : 'https://www.linkedin.com/developers/apps'} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">Open developer dashboard<ExternalLink className="size-3.5" /></a>
                    </div>
                  </details>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {data && tab === 'pages' && metaConnected && <MetaPages workspaceId={workspaceId} canManage={canManage} onReconnect={() => connect('meta')} />}
      {data && tab === 'ads' && metaConnected && <MetaAds workspaceId={workspaceId} canManage={canManage} onReconnect={() => connect('meta')} />}
      {data && tab === 'linkedin' && linkedinConnected && <LinkedInPanel workspaceId={workspaceId} canManage={canManage} onReconnect={() => connect('linkedin')} />}
    </div>
  )
}
