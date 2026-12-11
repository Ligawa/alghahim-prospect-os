import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { MarketingError, authorizeMarketing, fromMinorUnits, getConnection, graph, marketingErrorResponse, toMinorUnits } from '@/lib/marketing'
import { postSourceLabel } from '@/lib/social-connections'

type Page = { id: string; name: string; category?: string; fan_count?: number; followers_count?: number; link?: string; picture?: { data?: { url?: string } }; access_token?: string }
type Paged<T> = { data: T[] }

const RANGES = new Set(['last_7d', 'last_14d', 'last_30d', 'last_90d'])
const OBJECTIVES = new Set(['OUTCOME_AWARENESS', 'OUTCOME_TRAFFIC', 'OUTCOME_ENGAGEMENT', 'OUTCOME_LEADS', 'OUTCOME_SALES'])
const AD_ACCOUNT = /^act_\d+$/
const NUMERIC_ID = /^\d+$/
const PAGE_METRICS = ['page_media_view', 'page_post_engagements', 'page_follows', 'page_views_total']

async function listPages(token: string) {
  const result = await graph<Paged<Page>>('me/accounts', token, { params: { fields: 'id,name,category,fan_count,followers_count,link,picture{url},access_token', limit: 50 } })
  return result.data
}

async function pageToken(token: string, pageId: string) {
  const page = (await listPages(token)).find((item) => item.id === pageId)
  if (!page?.access_token) throw new MarketingError('That Page is not available to the connected account.', 404)
  return page.access_token
}

const sumInsights = (rows: { spend?: string; impressions?: string; clicks?: string; reach?: string }[]) => rows.reduce((total, row) => ({
  spend: total.spend + Number(row.spend ?? 0),
  impressions: total.impressions + Number(row.impressions ?? 0),
  clicks: total.clicks + Number(row.clicks ?? 0),
  reach: total.reach + Number(row.reach ?? 0),
}), { spend: 0, impressions: 0, clicks: 0, reach: 0 })

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams
  const workspaceId = params.get('workspaceId')
  const auth = await authorizeMarketing(workspaceId)
  if ('response' in auth) return auth.response
  try {
    const connection = await getConnection(auth.service, workspaceId!, 'meta')
    const view = params.get('view')

    if (view === 'pages') {
      const pages = await listPages(connection.token)
      return NextResponse.json({ pages: pages.map(({ access_token: _token, ...page }) => ({ ...page, picture: page.picture?.data?.url ?? null })) })
    }

    if (view === 'page') {
      const pageId = params.get('pageId') ?? ''
      if (!NUMERIC_ID.test(pageId)) return NextResponse.json({ error: 'Choose a Page.' }, { status: 400 })
      const token = await pageToken(connection.token, pageId)
      const until = Math.floor(Date.now() / 1000)
      const since = until - 28 * 86400
      const [posts, ...metrics] = await Promise.allSettled([
        graph<Paged<{ id: string; message?: string; created_time: string; permalink_url?: string; shares?: { count: number }; reactions?: { summary?: { total_count: number } }; comments?: { summary?: { total_count: number } } }>>(`${pageId}/posts`, token, { params: { fields: 'id,message,created_time,permalink_url,shares,reactions.summary(true).limit(0),comments.summary(true).limit(0)', limit: 10 } }),
        ...PAGE_METRICS.map((metric) => graph<Paged<{ name: string; values: { value: number; end_time: string }[] }>>(`${pageId}/insights`, token, { params: { metric, period: 'day', since, until } })),
      ])
      const series = PAGE_METRICS.flatMap((metric, index) => {
        const result = metrics[index]
        if (result.status !== 'fulfilled') return []
        const values = result.value.data[0]?.values ?? []
        return [{ metric, total: values.reduce((sum, item) => sum + (typeof item.value === 'number' ? item.value : 0), 0), values: values.map((item) => ({ date: item.end_time, value: typeof item.value === 'number' ? item.value : 0 })) }]
      })
      return NextResponse.json({
        posts: posts.status === 'fulfilled' ? posts.value.data.map((post) => ({ id: post.id, message: post.message ?? '', createdAt: post.created_time, url: post.permalink_url ?? null, reactions: post.reactions?.summary?.total_count ?? 0, comments: post.comments?.summary?.total_count ?? 0, shares: post.shares?.count ?? 0 })) : [],
        insights: series,
      })
    }

    if (view === 'adaccounts') {
      const result = await graph<Paged<{ id: string; name: string; account_status: number; currency: string; amount_spent?: string; business_name?: string }>>('me/adaccounts', connection.token, { params: { fields: 'id,name,account_status,currency,amount_spent,business_name', limit: 50 } })
      return NextResponse.json({ accounts: result.data.map((account) => ({ ...account, amount_spent: fromMinorUnits(Number(account.amount_spent ?? 0), account.currency) })) })
    }

    if (view === 'ads') {
      const adAccountId = params.get('adAccountId') ?? ''
      const range = params.get('range') ?? 'last_30d'
      if (!AD_ACCOUNT.test(adAccountId) || !RANGES.has(range)) return NextResponse.json({ error: 'Choose an ad account and date range.' }, { status: 400 })
      const [campaigns, daily, account] = await Promise.all([
        graph<Paged<{ id: string; name: string; objective?: string; status: string; effective_status: string; daily_budget?: string; insights?: Paged<{ spend?: string; impressions?: string; clicks?: string; reach?: string; ctr?: string; cpc?: string }> }>>(`${adAccountId}/campaigns`, connection.token, { params: { fields: `id,name,objective,status,effective_status,daily_budget,insights.date_preset(${range}){spend,impressions,clicks,reach,ctr,cpc}`, limit: 50 } }),
        graph<Paged<{ date_start: string; spend?: string; impressions?: string; clicks?: string; reach?: string }>>(`${adAccountId}/insights`, connection.token, { params: { fields: 'spend,impressions,clicks,reach', date_preset: range, time_increment: 1, limit: 100 } }),
        graph<{ currency: string }>(adAccountId, connection.token, { params: { fields: 'currency' } }),
      ])
      return NextResponse.json({
        currency: account.currency,
        totals: sumInsights(daily.data),
        daily: daily.data.map((row) => ({ date: row.date_start, spend: Number(row.spend ?? 0), clicks: Number(row.clicks ?? 0), impressions: Number(row.impressions ?? 0) })),
        campaigns: campaigns.data.map((campaign) => {
          const stats = campaign.insights?.data?.[0]
          return { id: campaign.id, name: campaign.name, objective: campaign.objective ?? null, status: campaign.status, effectiveStatus: campaign.effective_status, dailyBudget: campaign.daily_budget ? fromMinorUnits(Number(campaign.daily_budget), account.currency) : null, spend: Number(stats?.spend ?? 0), impressions: Number(stats?.impressions ?? 0), clicks: Number(stats?.clicks ?? 0), reach: Number(stats?.reach ?? 0), ctr: Number(stats?.ctr ?? 0), cpc: Number(stats?.cpc ?? 0) }
        }),
      })
    }

    return NextResponse.json({ error: 'Unknown view.' }, { status: 400 })
  } catch (error) {
    return marketingErrorResponse(error)
  }
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeMarketing(workspaceId, { admin: true })
  if ('response' in auth) return auth.response
  const audit = (eventType: string, metadata: Record<string, unknown>) => recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType, metadata })
  try {
    const connection = await getConnection(auth.service, workspaceId!, 'meta')

    if (body.action === 'publish') {
      const message = String(body.message ?? '').trim()
      const link = String(body.link ?? '').trim()
      if (!NUMERIC_ID.test(String(body.pageId)) || !message || message.length > 5000) return NextResponse.json({ error: 'Choose a Page and write a post under 5,000 characters.' }, { status: 400 })
      if (link && !/^https?:\/\//i.test(link)) return NextResponse.json({ error: 'The link must start with http:// or https://.' }, { status: 400 })
      const token = await pageToken(connection.token, String(body.pageId))
      const result = await graph<{ id: string }>(`${body.pageId}/feed`, token, { method: 'POST', params: { message, link: link || undefined } })
      await audit('facebook_post_published', { pageId: body.pageId, postId: result.id, source: postSourceLabel('meta', connection.source), target: 'facebook_page', connectionSource: connection.source })
      return NextResponse.json({ ok: true, id: result.id })
    }

    if (body.action === 'create-campaign') {
      const name = String(body.name ?? '').trim()
      if (!AD_ACCOUNT.test(String(body.adAccountId)) || !name || name.length > 120 || !OBJECTIVES.has(body.objective)) return NextResponse.json({ error: 'Choose an ad account, objective and campaign name.' }, { status: 400 })
      const budget = Number(body.dailyBudget)
      if (!Number.isFinite(budget) || budget <= 0) return NextResponse.json({ error: 'Enter a daily budget greater than zero.' }, { status: 400 })
      const account = await graph<{ currency: string }>(String(body.adAccountId), connection.token, { params: { fields: 'currency' } })
      const result = await graph<{ id: string }>(`${body.adAccountId}/campaigns`, connection.token, { method: 'POST', params: { name, objective: body.objective, status: 'PAUSED', special_ad_categories: '[]', daily_budget: toMinorUnits(budget, account.currency), bid_strategy: 'LOWEST_COST_WITHOUT_CAP' } })
      await audit('meta_campaign_created', { adAccountId: body.adAccountId, campaignId: result.id })
      return NextResponse.json({ ok: true, id: result.id })
    }

    if (body.action === 'set-status') {
      if (!NUMERIC_ID.test(String(body.campaignId)) || !['ACTIVE', 'PAUSED'].includes(body.status)) return NextResponse.json({ error: 'Choose a campaign and status.' }, { status: 400 })
      await graph<{ success: boolean }>(String(body.campaignId), connection.token, { method: 'POST', params: { status: body.status } })
      await audit('meta_campaign_status', { campaignId: body.campaignId, status: body.status })
      return NextResponse.json({ ok: true })
    }

    if (body.action === 'set-budget') {
      const budget = Number(body.dailyBudget)
      if (!NUMERIC_ID.test(String(body.campaignId)) || !Number.isFinite(budget) || budget <= 0 || typeof body.currency !== 'string') return NextResponse.json({ error: 'Enter a daily budget greater than zero.' }, { status: 400 })
      await graph<{ success: boolean }>(String(body.campaignId), connection.token, { method: 'POST', params: { daily_budget: toMinorUnits(budget, body.currency) } })
      await audit('meta_campaign_budget', { campaignId: body.campaignId, dailyBudget: budget })
      return NextResponse.json({ ok: true })
    }

    return NextResponse.json({ error: 'Unknown action.' }, { status: 400 })
  } catch (error) {
    return marketingErrorResponse(error)
  }
}
