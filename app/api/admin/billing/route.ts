import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { ENTITLEMENTS } from '@/lib/entitlements'
import { PLANS } from '@/lib/billing-plans'
import { getPayHeroConfig, getServiceWalletBalance, payHeroConfigured } from '@/lib/payhero'

export async function GET() {
  const auth = await requireAdminApi('billing')
  if ('error' in auth) return auth.error
  const { service } = auth

  const [fullTransactions, fullSubscriptions, workspaces, users] = await Promise.all([
    service.from('billing_transactions').select('reference, workspace_id, user_id, plan, amount, currency, status, created_at, provider, mpesa_receipt').order('created_at', { ascending: false }).limit(300),
    service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, trial_ends_at, grace_ends_at, billing_phone, last_reference, paystack_subscription_code, provider'),
    service.from('workspaces').select('id, name'),
    listAllAuthUsers(service),
  ])
  // Tolerate the pre-PayHero schema until the migration is applied live.
  const transactions = fullTransactions.error
    ? await service.from('billing_transactions').select('reference, workspace_id, user_id, plan, amount, currency, status, created_at').order('created_at', { ascending: false }).limit(300)
    : fullTransactions
  const subscriptions = fullSubscriptions.error
    ? await service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, last_reference, paystack_subscription_code')
    : fullSubscriptions

  const workspaceName = new Map((workspaces.data ?? []).map((workspace) => [workspace.id, workspace.name]))
  const emailById = new Map(users.map((user) => [user.id, user.email]))
  const rows = transactions.data ?? []
  const paid = rows.filter((row) => row.status === 'success')
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).getTime()

  const subs = subscriptions.data ?? []
  const planPrices = Object.fromEntries(Object.keys(ENTITLEMENTS).map((key) => [key, key === 'free' ? 0 : PLANS[key as keyof typeof PLANS].monthlyPrice]))
  const active = subs.filter((sub) => ['active', 'attention', 'non-renewing'].includes(sub.status) && sub.plan !== 'free')
  const trialSubs = subs.filter((sub) => sub.status === 'trial' && sub.plan !== 'free')

  const payHeroConfig = getPayHeroConfig()
  let wallet: { availableBalance: number; currency: string; lowFloat: boolean; thresholdKes: number } | null = null
  let walletError: string | null = null
  if (payHeroConfig.enabled && payHeroConfigured()) {
    try {
      const balance = await getServiceWalletBalance()
      wallet = { availableBalance: balance.availableBalance, currency: balance.currency, lowFloat: balance.availableBalance < payHeroConfig.lowFloatThresholdKes, thresholdKes: payHeroConfig.lowFloatThresholdKes }
    } catch (error) {
      walletError = error instanceof Error ? error.message : 'Could not read the PayHero service wallet.'
    }
  }

  return NextResponse.json({
    payhero: { enabled: payHeroConfig.enabled, configured: payHeroConfigured(), testMode: payHeroConfig.testMode, wallet, walletError },
    summary: {
      collected: paid.reduce((sum, row) => sum + row.amount, 0),
      collectedThisMonth: paid.filter((row) => new Date(row.created_at).getTime() >= monthStart).reduce((sum, row) => sum + row.amount, 0),
      successful: paid.length,
      failed: rows.filter((row) => ['failed', 'abandoned', 'init_failed'].includes(row.status)).length,
      pending: rows.filter((row) => row.status === 'pending').length,
      activeSubscriptions: active.length,
      trialSubscriptions: trialSubs.length,
      manualSubscriptions: active.filter((sub) => sub.last_reference?.startsWith('manual-')).length,
      atRisk: subs.filter((sub) => sub.status === 'attention' || sub.status === 'non-renewing').length,
      planPrices,
    },
    transactions: rows.map((row) => ({ ...row, workspace_name: workspaceName.get(row.workspace_id) ?? 'Deleted workspace', user_email: row.user_id ? emailById.get(row.user_id) ?? null : null })),
    subscriptions: subs.map((sub) => ({ ...sub, workspace_name: workspaceName.get(sub.workspace_id) ?? 'Deleted workspace', manual: !!sub.last_reference?.startsWith('manual-') })),
    workspaces: workspaces.data ?? [],
  })
}
