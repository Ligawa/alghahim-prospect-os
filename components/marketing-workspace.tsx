'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { Loader2, Megaphone } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MetaAds, MetaPages } from '@/components/marketing-meta'
import { LinkedInPanel } from '@/components/marketing-linkedin'
import { Card, ErrorNote, LinkedInMark, marketingFetcher } from '@/components/marketing-shared'

type Provider = 'meta' | 'linkedin'
type Connection = { provider: Provider; status: string; source: 'own' | 'shared' | null; displayName: string | null; tokenExpiresAt: string | null; scopes: string[]; expired: boolean; connectedAt: string | null; lastCheckedAt: string; label: string; fixHint: string | null }
type Capabilities = Record<Provider, { can: string[]; cannot: string[]; approvalNeeded: string[] }>
type ConnectionsData = { canManage: boolean; connections: Record<Provider, Connection>; capabilities: Capabilities }
type Tab = 'connections' | 'pages' | 'ads' | 'linkedin'

const providerInfo: Record<Provider, { name: string; description: string }> = {
  meta: { name: 'Facebook & Meta', description: 'Manage Facebook Pages, publish posts, run Meta ad campaigns and see performance in one place.' },
  linkedin: { name: 'LinkedIn', description: 'Publish updates to the connected personal LinkedIn profile. Company Page posting needs LinkedIn Community Management API approval and is not available yet.' },
}

function MetaMark() {
  return <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5" fill="currentColor"><path d="M12 2.04c-5.5 0-10 4.49-10 10.02 0 5 3.66 9.15 8.44 9.9v-7H7.9v-2.9h2.54V9.85c0-2.51 1.49-3.89 3.78-3.89 1.09 0 2.23.19 2.23.19v2.47h-1.26c-1.24 0-1.63.77-1.63 1.56v1.88h2.78l-.45 2.9h-2.33v7a10 10 0 0 0 8.44-9.9c0-5.53-4.5-10.02-10-10.02Z" /></svg>
}

export function MarketingWorkspace({ workspaceId }: { workspaceId: string | null; returnStatus?: { status: string; provider: string; detail: string } | null }) {
  const [tab, setTab] = useState<Tab>('connections')
  const { data, error: loadError, isLoading } = useSWR<ConnectionsData>(workspaceId ? `/api/marketing/connections?workspaceId=${workspaceId}` : null, marketingFetcher, { revalidateOnFocus: true })

  if (!workspaceId) return <p className="text-sm text-muted-foreground">Select a workspace to manage marketing accounts.</p>

  const metaConnected = Boolean(data && data.connections.meta.status !== 'not_connected' && !data.connections.meta.expired)
  const linkedinConnected = Boolean(data && data.connections.linkedin.status !== 'not_connected' && !data.connections.linkedin.expired)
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
        <p className="max-w-2xl text-sm text-muted-foreground">Connect your workspace&apos;s own LinkedIn and Meta accounts, or use the shared platform account where one is connected — each card says whose account it is. Posts are recorded with their source.</p>
      </header>

      <nav aria-label="Marketing sections" className="flex gap-1 overflow-x-auto rounded-xl bg-muted p-1">
        {tabs.map(({ key, label, needs }) => (
          <button key={key} onClick={() => setTab(key)} aria-current={tab === key ? 'page' : undefined} disabled={needs === false} title={needs === false ? 'Not connected by the platform yet' : undefined} className={`whitespace-nowrap rounded-lg px-4 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-40 ${tab === key ? 'bg-background shadow-sm' : 'text-muted-foreground hover:text-foreground'}`}>{label}</button>
        ))}
      </nav>

      {isLoading && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading connections</p>}
      {loadError && <ErrorNote error={loadError} />}

      {data && tab === 'connections' && (
        <div className="grid gap-5 lg:grid-cols-2">
          {(['meta', 'linkedin'] as Provider[]).map((provider) => {
            const connection = data.connections[provider]
            return (
              <Card key={provider} title={providerInfo[provider].name} description={providerInfo[provider].description} action={<span className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">{provider === 'meta' ? <MetaMark /> : <LinkedInMark />}</span>}>
                <div className="flex flex-col gap-4">
                  {connection && connection.status !== 'not_connected' ? (
                    <div className="flex flex-col gap-1 rounded-xl bg-muted/60 p-4 text-sm">
                      <p className="font-medium">{connection.displayName ?? connection.label}</p>
                      <p className={connection.expired ? 'text-destructive' : 'text-muted-foreground'}>
                        {connection.label}
                        {connection.tokenExpiresAt ? ` · ${connection.expired ? 'expired' : 'active until'} ${new Date(connection.tokenExpiresAt).toLocaleDateString()}` : ''}
                        {` · status checked ${new Date(connection.lastCheckedAt).toLocaleDateString()}`}
                      </p>
                      {connection.fixHint && <p className="text-muted-foreground">{connection.fixHint}</p>}
                    </div>
                  ) : <p className="rounded-xl bg-muted/60 p-4 text-sm text-muted-foreground">Not connected. A Workspace Owner/Admin can connect this workspace&apos;s own account securely through the provider{connection ? ` (status checked ${new Date(connection.lastCheckedAt).toLocaleDateString()})` : ''}.</p>}
                  <div className="flex flex-wrap gap-2">
                    {canManage && <a href={`/api/marketing/connect/${provider}?workspaceId=${encodeURIComponent(workspaceId)}`} className={`inline-flex h-9 items-center justify-center rounded-md px-3 text-sm font-medium ${connection ? 'border border-input bg-background hover:bg-accent' : 'bg-primary text-primary-foreground hover:bg-primary/90'}`}>{connection && connection.status !== 'not_connected' ? (connection.source === 'own' ? 'Reconnect account' : 'Connect your own account') : `Connect ${providerInfo[provider].name}`}</a>}
                    {connection && connection.status !== 'not_connected' && !connection.expired && <Button variant="outline" onClick={() => setTab(provider === 'meta' ? 'pages' : 'linkedin')}>{provider === 'meta' ? <Megaphone /> : <LinkedInMark className="size-4" />}Open {providerInfo[provider].name}</Button>}
                  </div>
                </div>
              </Card>
            )
          })}
        </div>
      )}

      {data && tab === 'connections' && (
        <Card title="What needs platform approval" description="Built only within the permissions that exist today. Nothing here scrapes LinkedIn or automates outreach — that breaches LinkedIn's terms and is never built.">
          <div className="grid gap-5 text-sm lg:grid-cols-2">
            {(['meta', 'linkedin'] as Provider[]).map((provider) => (
              <div key={provider} className="flex flex-col gap-2">
                <p className="font-medium">{providerInfo[provider].name}</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {data.capabilities[provider].can.map((item) => <li key={item}>{item}</li>)}
                  {data.capabilities[provider].cannot.map((item) => <li key={item}>{item}</li>)}
                </ul>
                <p className="font-medium">Approvals needed</p>
                <ul className="list-disc pl-5 text-muted-foreground">
                  {data.capabilities[provider].approvalNeeded.map((item) => <li key={item}>{item}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </Card>
      )}

      {data && tab === 'pages' && metaConnected && <MetaPages workspaceId={workspaceId} canManage={canManage} />}
      {data && tab === 'ads' && metaConnected && <MetaAds workspaceId={workspaceId} canManage={canManage} />}
      {data && tab === 'linkedin' && linkedinConnected && <LinkedInPanel workspaceId={workspaceId} canManage={canManage} />}
    </div>
  )
}
