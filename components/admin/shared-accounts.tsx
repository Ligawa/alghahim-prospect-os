'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import useSWR from 'swr'
import { Copy, ExternalLink, Loader2, Megaphone, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge, Notice, Panel, Skeleton, fetcher } from '@/components/admin/ui'

type Provider = 'meta' | 'linkedin'
type Connection = { display_name: string | null; token_expires_at: string | null; scopes: string[]; expired: boolean; updated_at: string }
type Data = { connections: Partial<Record<Provider, Connection>>; providers: Record<Provider, { configured: boolean; redirectUri: string; scopes: string[] }> }

const info: Record<Provider, { name: string; dashboard: string; redirectHint: string }> = {
  meta: { name: 'Facebook & Meta', dashboard: 'https://developers.facebook.com/apps', redirectHint: 'Facebook Login > Settings > Valid OAuth Redirect URIs' },
  linkedin: { name: 'LinkedIn', dashboard: 'https://www.linkedin.com/developers/apps', redirectHint: 'Auth > Authorized redirect URLs for your app' },
}

async function send(url: string, method: 'POST' | 'DELETE', body?: unknown) {
  const response = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined })
  const json = await response.json().catch(() => ({}))
  if (!response.ok) throw new Error(json.error ?? 'That did not work. Please try again.')
  return json
}

function ReturnNotice() {
  const params = useSearchParams()
  const status = params.get('marketing')
  const provider = params.get('provider') as Provider | null
  if (status === 'connected') return <Notice tone="primary">{provider && info[provider] ? info[provider].name : 'The account'} is now connected and shared with every workspace.</Notice>
  if (status === 'error') return <Notice tone="danger">{params.get('detail') || 'The connection could not be completed.'}</Notice>
  return null
}

function Accounts() {
  const { data, error, isLoading, mutate } = useSWR<Data>('/api/admin/marketing', fetcher)
  const [busy, setBusy] = useState<Provider | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [pending, setPending] = useState<{ provider: Provider; url: string } | null>(null)
  const [copied, setCopied] = useState<Provider | null>(null)

  async function connect(provider: Provider) {
    setBusy(provider)
    setProblem(null)
    setPending(null)
    const inFrame = window.self !== window.top
    const popup = inFrame ? window.open('', '_blank') : null
    if (popup) popup.opener = null
    try {
      const { url } = await send('/api/admin/marketing', 'POST', { provider })
      if (!inFrame) window.location.href = url
      else if (popup && !popup.closed) popup.location.href = url
      else setPending({ provider, url })
    } catch (reason) {
      popup?.close()
      setProblem(reason instanceof Error ? reason.message : 'That did not work.')
    } finally {
      setBusy(null)
    }
  }

  async function disconnect(provider: Provider) {
    if (!window.confirm(`Disconnect the shared ${info[provider].name} account? Every workspace loses access until you reconnect it.`)) return
    setBusy(provider)
    setProblem(null)
    try {
      await send(`/api/admin/marketing?provider=${provider}`, 'DELETE')
      await mutate()
    } catch (reason) {
      setProblem(reason instanceof Error ? reason.message : 'That did not work.')
    } finally {
      setBusy(null)
    }
  }

  async function copy(provider: Provider, value: string) {
    await navigator.clipboard.writeText(value)
    setCopied(provider)
    setTimeout(() => setCopied(null), 1500)
  }

  return (
    <Panel title="Shared social accounts" description="Connect one LinkedIn and one Facebook & Meta account here. Every workspace publishes through these accounts, so workspace owners never need to connect their own.">
      <div className="flex flex-col gap-4">
        {error && <Notice tone="danger">{error.message}</Notice>}
        {problem && <Notice tone="danger">{problem}</Notice>}
        {pending && (
          <Notice tone="primary">
            Your browser blocked the sign-in window.{' '}
            <a href={pending.url} target="_blank" rel="noopener noreferrer" onClick={() => setPending(null)} className="inline-flex items-center gap-1 font-medium underline underline-offset-2">Continue to {info[pending.provider].name}<ExternalLink className="size-3.5" /></a>
          </Notice>
        )}
        {isLoading || !data ? <Skeleton className="h-48" /> : (
          <div className="grid gap-4 lg:grid-cols-2">
            {(['linkedin', 'meta'] as Provider[]).map((provider) => {
              const connection = data.connections[provider]
              const config = data.providers[provider]
              return (
                <div key={provider} className="flex flex-col gap-3 rounded-xl border border-border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold">{info[provider].name}</p>
                    {connection ? <Badge>{connection.expired ? 'Expired' : 'Connected'}</Badge> : <Badge>Not connected</Badge>}
                  </div>
                  {connection ? (
                    <div className="rounded-lg bg-muted/60 p-3 text-sm">
                      <p className="font-medium">{connection.display_name ?? 'Connected account'}</p>
                      <p className={connection.expired ? 'text-destructive' : 'text-muted-foreground'}>{connection.expired ? 'Token expired. Reconnect to restore publishing.' : connection.token_expires_at ? `Active until ${new Date(connection.token_expires_at).toLocaleDateString()}` : 'No expiry reported'}</p>
                    </div>
                  ) : <p className="text-sm text-muted-foreground">Sign in with the account you want the whole platform to use.</p>}
                  {!config.configured && <p className="text-sm text-destructive">The API credentials for this app are not set in the project variables.</p>}
                  <div className="flex flex-wrap gap-2">
                    <Button onClick={() => connect(provider)} disabled={busy === provider || !config.configured}>{busy === provider ? <Loader2 className="animate-spin" /> : provider === 'meta' ? <Megaphone /> : null}{connection ? 'Reconnect' : `Connect ${info[provider].name}`}</Button>
                    {connection && <Button variant="outline" onClick={() => disconnect(provider)} disabled={busy === provider}><Unplug />Disconnect</Button>}
                  </div>
                  <details open={!connection} className="rounded-lg border border-border px-3 py-2 text-sm">
                    <summary className="cursor-pointer font-medium">Redirect URL and permissions</summary>
                    <div className="mt-3 flex flex-col gap-2">
                      <p className="text-muted-foreground">Add this exact URL under {info[provider].redirectHint}.</p>
                      <div className="flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg bg-muted px-3 py-2 text-xs">{config.redirectUri}</code><Button size="icon" variant="outline" onClick={() => copy(provider, config.redirectUri)} aria-label="Copy redirect URL"><Copy /></Button></div>
                      {copied === provider && <p className="text-xs text-primary">Copied</p>}
                      <p className="text-muted-foreground">Permissions requested: {config.scopes.join(', ')}.</p>
                      <a href={info[provider].dashboard} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2">Open developer dashboard<ExternalLink className="size-3.5" /></a>
                    </div>
                  </details>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </Panel>
  )
}

export function SharedAccounts() {
  return (
    <Suspense fallback={<Skeleton className="h-64" />}>
      <ReturnNotice />
      <Accounts />
    </Suspense>
  )
}
