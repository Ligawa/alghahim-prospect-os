'use client'

import { type FormEvent, useEffect, useState } from 'react'
import useSWR from 'swr'
import { ExternalLink, Loader2, Pause, Play, Plus, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, ErrorNote, Stat, formatMoney, formatNumber, inputClass, marketingFetcher, marketingSend } from '@/components/marketing-shared'

type PageItem = { id: string; name: string; category?: string; fan_count?: number; followers_count?: number; link?: string; picture: string | null }
type PageDetail = { posts: { id: string; message: string; createdAt: string; url: string | null; reactions: number; comments: number; shares: number }[]; insights: { metric: string; total: number; values: { date: string; value: number }[] }[] }
type AdAccount = { id: string; name: string; account_status: number; currency: string; amount_spent: number; business_name?: string }
type Campaign = { id: string; name: string; objective: string | null; status: string; effectiveStatus: string; dailyBudget: number | null; spend: number; impressions: number; clicks: number; reach: number; ctr: number; cpc: number }
type AdsData = { currency: string; totals: { spend: number; impressions: number; clicks: number; reach: number }; daily: { date: string; spend: number; clicks: number; impressions: number }[]; campaigns: Campaign[] }

const metricLabels: Record<string, string> = { page_media_view: 'Content views', page_post_engagements: 'Post engagements', page_follows: 'Total followers', page_views_total: 'Page visits' }
const objectives = [['OUTCOME_TRAFFIC', 'Traffic'], ['OUTCOME_LEADS', 'Leads'], ['OUTCOME_ENGAGEMENT', 'Engagement'], ['OUTCOME_AWARENESS', 'Awareness'], ['OUTCOME_SALES', 'Sales']]
const ranges = [['last_7d', '7 days'], ['last_14d', '14 days'], ['last_30d', '30 days'], ['last_90d', '90 days']]

export function MetaPages({ workspaceId, canManage, onReconnect }: { workspaceId: string; canManage: boolean; onReconnect?: () => void }) {
  const { data, error, isLoading } = useSWR<{ pages: PageItem[] }>(`/api/marketing/meta?workspaceId=${workspaceId}&view=pages`, marketingFetcher, { revalidateOnFocus: false })
  const [pageId, setPageId] = useState('')
  const selected = data?.pages.find((page) => page.id === pageId) ?? data?.pages[0]
  const detail = useSWR<PageDetail>(selected ? `/api/marketing/meta?workspaceId=${workspaceId}&view=page&pageId=${selected.id}` : null, marketingFetcher, { revalidateOnFocus: false })
  const [message, setMessage] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const [postError, setPostError] = useState<unknown>(null)
  const [published, setPublished] = useState(false)

  async function publish(event: FormEvent) {
    event.preventDefault()
    if (!selected) return
    setBusy(true)
    setPostError(null)
    setPublished(false)
    try {
      await marketingSend('/api/marketing/meta', 'POST', { workspaceId, action: 'publish', pageId: selected.id, message, link })
      setMessage('')
      setLink('')
      setPublished(true)
      await detail.mutate()
    } catch (reason) {
      setPostError(reason)
    } finally {
      setBusy(false)
    }
  }

  if (isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading your Facebook Pages</p>
  if (error) return <ErrorNote error={error} onReconnect={onReconnect} />
  if (!data?.pages.length) return <Card title="No Facebook Pages found" description="The connected Facebook account (your workspace's own, or the shared platform account if shown as shared on the Connections tab) does not manage any Pages, or access to them was not granted. Reconnect the account that owns the Pages and select them. Instagram publishing and lead-ads capture need further Meta approvals and are not available yet." action={canManage && onReconnect ? <Button variant="outline" onClick={onReconnect}>Reconnect</Button> : undefined}><span /></Card>

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="page-select" className="text-sm font-medium">Page</label>
        <select id="page-select" value={selected?.id} onChange={(event) => setPageId(event.target.value)} className={`${inputClass} max-w-xs`}>
          {data.pages.map((page) => <option key={page.id} value={page.id}>{page.name}</option>)}
        </select>
        {selected?.link && <a href={selected.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">View on Facebook<ExternalLink className="size-3.5" /></a>}
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Followers" value={formatNumber(selected?.followers_count ?? selected?.fan_count ?? 0)} />
        <Stat label="Page likes" value={formatNumber(selected?.fan_count ?? 0)} />
        {(detail.data?.insights ?? []).filter((item) => item.metric !== 'page_follows').slice(0, 2).map((item) => <Stat key={item.metric} label={`${metricLabels[item.metric] ?? item.metric} (28 days)`} value={formatNumber(item.total)} />)}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Create a post" description="Publish to this Page immediately.">
          <form onSubmit={publish} className="flex flex-col gap-3">
            <label htmlFor="fb-message" className="sr-only">Post text</label>
            <textarea id="fb-message" value={message} onChange={(event) => setMessage(event.target.value)} rows={5} maxLength={5000} required disabled={!canManage} placeholder="What do you want to tell your audience?" className={inputClass} />
            <label htmlFor="fb-link" className="sr-only">Link (optional)</label>
            <input id="fb-link" type="url" value={link} onChange={(event) => setLink(event.target.value)} disabled={!canManage} placeholder="https://example.com (optional link)" className={inputClass} />
            <Button type="submit" disabled={busy || !message.trim() || !canManage} className="self-end">{busy ? <Loader2 className="animate-spin" /> : <Send />}Publish to {selected?.name}</Button>
            {!canManage && <p className="text-sm text-muted-foreground">Only the Workspace Owner/Admin can publish.</p>}
            {published && <p className="text-sm text-primary">Your post is live on Facebook.</p>}
            <ErrorNote error={postError} onReconnect={onReconnect} />
          </form>
        </Card>
        <Card title="Recent posts" description="Engagement on your latest Page posts.">
          {detail.isLoading ? <Loader2 className="size-4 animate-spin text-muted-foreground" /> : detail.error ? <ErrorNote error={detail.error} onReconnect={onReconnect} /> : !detail.data?.posts.length ? <p className="text-sm text-muted-foreground">No posts yet.</p> : (
            <ul className="flex flex-col divide-y divide-border">
              {detail.data.posts.map((post) => (
                <li key={post.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0">
                  <p className="line-clamp-2 text-sm">{post.message || 'Post without text'}</p>
                  <p className="text-xs text-muted-foreground">{new Date(post.createdAt).toLocaleDateString()} · {post.reactions} reactions · {post.comments} comments · {post.shares} shares{post.url && <> · <a href={post.url} target="_blank" rel="noreferrer" className="underline underline-offset-2">Open</a></>}</p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  )
}

function DailyChart({ daily, currency }: { daily: AdsData['daily']; currency: string }) {
  const [metric, setMetric] = useState<'spend' | 'clicks' | 'impressions'>('spend')
  const max = Math.max(1, ...daily.map((day) => day[metric]))
  return (
    <Card title="Daily performance" action={<div role="group" aria-label="Chart metric" className="flex gap-1 rounded-xl bg-muted p-1">{(['spend', 'clicks', 'impressions'] as const).map((key) => <button key={key} onClick={() => setMetric(key)} aria-pressed={metric === key} className={`rounded-lg px-3 py-1 text-xs font-medium capitalize ${metric === key ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>{key}</button>)}</div>}>
      {daily.length === 0 ? <p className="text-sm text-muted-foreground">No delivery in this period yet.</p> : (
        <div className="flex h-40 items-end gap-1" role="img" aria-label={`Daily ${metric} for the selected period`}>
          {daily.map((day) => <div key={day.date} title={`${day.date}: ${metric === 'spend' ? formatMoney(day.spend, currency) : formatNumber(day[metric])}`} className="min-h-1 flex-1 rounded-t bg-primary/80 hover:bg-primary" style={{ height: `${(day[metric] / max) * 100}%` }} />)}
        </div>
      )}
    </Card>
  )
}

function NewCampaign({ workspaceId, adAccountId, currency, onCreated }: { workspaceId: string; adAccountId: string; currency: string; onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ name: '', objective: 'OUTCOME_TRAFFIC', dailyBudget: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)

  async function create(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    try {
      await marketingSend('/api/marketing/meta', 'POST', { workspaceId, action: 'create-campaign', adAccountId, name: form.name, objective: form.objective, dailyBudget: Number(form.dailyBudget) })
      setForm({ name: '', objective: 'OUTCOME_TRAFFIC', dailyBudget: '' })
      setOpen(false)
      onCreated()
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return <Button onClick={() => setOpen(true)}><Plus />New campaign</Button>
  return (
    <form onSubmit={create} className="flex w-full flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4">
      <div className="grid gap-3 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5"><label htmlFor="camp-name" className="text-sm font-medium">Campaign name</label><input id="camp-name" required maxLength={120} value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} className={inputClass} /></div>
        <div className="flex flex-col gap-1.5"><label htmlFor="camp-objective" className="text-sm font-medium">Objective</label><select id="camp-objective" value={form.objective} onChange={(event) => setForm({ ...form, objective: event.target.value })} className={inputClass}>{objectives.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></div>
        <div className="flex flex-col gap-1.5"><label htmlFor="camp-budget" className="text-sm font-medium">Daily budget ({currency})</label><input id="camp-budget" required type="number" min="1" step="any" value={form.dailyBudget} onChange={(event) => setForm({ ...form, dailyBudget: event.target.value })} className={inputClass} /></div>
      </div>
      <p className="text-xs text-muted-foreground">The campaign is created paused. Add an audience and creative in Ads Manager, then start it here.</p>
      <ErrorNote error={error} />
      <div className="flex justify-end gap-2"><Button type="button" variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={busy}>{busy && <Loader2 className="animate-spin" />}Create paused campaign</Button></div>
    </form>
  )
}

function CampaignRow({ campaign, currency, workspaceId, canManage, onChanged }: { campaign: Campaign; currency: string; workspaceId: string; canManage: boolean; onChanged: () => void }) {
  const [busy, setBusy] = useState(false)
  const [editing, setEditing] = useState(false)
  const [budget, setBudget] = useState(String(campaign.dailyBudget ?? ''))
  const [error, setError] = useState<unknown>(null)
  const active = campaign.status === 'ACTIVE'

  async function run(payload: Record<string, unknown>) {
    setBusy(true)
    setError(null)
    try {
      await marketingSend('/api/marketing/meta', 'POST', { workspaceId, ...payload })
      setEditing(false)
      onChanged()
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(false)
    }
  }

  return (
    <tr className="border-t border-border align-top">
      <td className="py-3 pr-3"><p className="font-medium">{campaign.name}</p><p className="text-xs text-muted-foreground">{campaign.effectiveStatus.replaceAll('_', ' ').toLowerCase()}{campaign.objective && ` · ${campaign.objective.replace('OUTCOME_', '').toLowerCase()}`}</p>{error != null && <div className="mt-2"><ErrorNote error={error} /></div>}</td>
      <td className="py-3 pr-3">{editing ? <span className="flex items-center gap-1"><input aria-label="Daily budget" type="number" min="1" step="any" value={budget} onChange={(event) => setBudget(event.target.value)} className={`${inputClass} w-24`} /><Button size="sm" disabled={busy} onClick={() => run({ action: 'set-budget', campaignId: campaign.id, currency, dailyBudget: Number(budget) })}>Save</Button></span> : <button disabled={!canManage || campaign.dailyBudget === null} onClick={() => setEditing(true)} className="text-left underline-offset-2 hover:underline disabled:no-underline">{campaign.dailyBudget === null ? 'Ad set level' : formatMoney(campaign.dailyBudget, currency)}</button>}</td>
      <td className="py-3 pr-3">{formatMoney(campaign.spend, currency)}</td>
      <td className="py-3 pr-3">{formatNumber(campaign.impressions)}</td>
      <td className="py-3 pr-3">{formatNumber(campaign.clicks)}</td>
      <td className="py-3 pr-3">{campaign.ctr ? `${campaign.ctr.toFixed(2)}%` : '-'}</td>
      <td className="py-3 text-right"><Button size="sm" variant="outline" disabled={busy || !canManage} onClick={() => run({ action: 'set-status', campaignId: campaign.id, status: active ? 'PAUSED' : 'ACTIVE' })}>{busy ? <Loader2 className="animate-spin" /> : active ? <Pause /> : <Play />}{active ? 'Pause' : 'Start'}</Button></td>
    </tr>
  )
}

export function MetaAds({ workspaceId, canManage, onReconnect }: { workspaceId: string; canManage: boolean; onReconnect?: () => void }) {
  const accounts = useSWR<{ accounts: AdAccount[] }>(`/api/marketing/meta?workspaceId=${workspaceId}&view=adaccounts`, marketingFetcher, { revalidateOnFocus: false })
  const [accountId, setAccountId] = useState('')
  const [range, setRange] = useState('last_30d')
  const selected = accounts.data?.accounts.find((account) => account.id === accountId) ?? accounts.data?.accounts[0]
  const ads = useSWR<AdsData>(selected ? `/api/marketing/meta?workspaceId=${workspaceId}&view=ads&adAccountId=${selected.id}&range=${range}` : null, marketingFetcher, { revalidateOnFocus: false })

  useEffect(() => { if (!accountId && accounts.data?.accounts[0]) setAccountId(accounts.data.accounts[0].id) }, [accounts.data, accountId])

  if (accounts.isLoading) return <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading your ad accounts</p>
  if (accounts.error) return <ErrorNote error={accounts.error} onReconnect={onReconnect} />
  if (!accounts.data?.accounts.length || !selected) return <Card title="No ad accounts found" description="The connected Facebook account has no ad account yet. Create one in Meta Ads Manager, then reconnect."><a href="https://adsmanager.facebook.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm underline underline-offset-2">Open Ads Manager<ExternalLink className="size-3.5" /></a></Card>

  const currency = ads.data?.currency ?? selected.currency
  const totals = ads.data?.totals
  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center gap-3">
        <label htmlFor="ad-account" className="text-sm font-medium">Ad account</label>
        <select id="ad-account" value={selected.id} onChange={(event) => setAccountId(event.target.value)} className={`${inputClass} max-w-xs`}>{accounts.data.accounts.map((account) => <option key={account.id} value={account.id}>{account.name}</option>)}</select>
        <div role="group" aria-label="Date range" className="flex gap-1 rounded-xl bg-muted p-1">{ranges.map(([value, label]) => <button key={value} onClick={() => setRange(value)} aria-pressed={range === value} className={`rounded-lg px-3 py-1 text-xs font-medium ${range === value ? 'bg-background shadow-sm' : 'text-muted-foreground'}`}>{label}</button>)}</div>
        <a href={`https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${selected.id.replace('act_', '')}`} target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">Open in Ads Manager<ExternalLink className="size-3.5" /></a>
      </div>

      {ads.error ? <ErrorNote error={ads.error} onReconnect={onReconnect} /> : ads.isLoading || !ads.data ? <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading performance</p> : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Spend" value={formatMoney(totals?.spend ?? 0, currency)} />
            <Stat label="Impressions" value={formatNumber(totals?.impressions ?? 0)} />
            <Stat label="Clicks" value={formatNumber(totals?.clicks ?? 0)} />
            <Stat label="Cost per click" value={totals?.clicks ? formatMoney((totals.spend) / totals.clicks, currency) : '-'} />
          </div>
          <DailyChart daily={ads.data.daily} currency={currency} />
          <Card title="Campaigns" description="Pause, start and set budgets without leaving Prospect OS." action={canManage ? <NewCampaign workspaceId={workspaceId} adAccountId={selected.id} currency={currency} onCreated={() => ads.mutate()} /> : undefined}>
            {ads.data.campaigns.length === 0 ? <p className="text-sm text-muted-foreground">No campaigns in this ad account yet.</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead><tr className="text-xs uppercase tracking-wide text-muted-foreground"><th className="pb-2 pr-3 font-medium">Campaign</th><th className="pb-2 pr-3 font-medium">Daily budget</th><th className="pb-2 pr-3 font-medium">Spend</th><th className="pb-2 pr-3 font-medium">Impressions</th><th className="pb-2 pr-3 font-medium">Clicks</th><th className="pb-2 pr-3 font-medium">CTR</th><th className="pb-2 text-right font-medium"><span className="sr-only">Actions</span></th></tr></thead>
                  <tbody>{ads.data.campaigns.map((campaign) => <CampaignRow key={campaign.id} campaign={campaign} currency={currency} workspaceId={workspaceId} canManage={canManage} onChanged={() => ads.mutate()} />)}</tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </div>
  )
}
