import { NextResponse } from 'next/server'
import { listAllAuthUsers, requireAdminApi } from '@/lib/admin-auth'
import { ENTITLEMENTS } from '@/lib/entitlements'

export async function GET() {
  const auth = await requireAdminApi()
  if ('error' in auth) return auth.error
  const { service } = auth

  const [transactions, subscriptions, workspaces, users] = await Promise.all([
    service.from('billing_transactions').select('reference, workspace_id, user_id, plan, amount, currency, status, created_at').order('created_at', { ascending: false }).limit(300),
    service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, last_reference, paystack_subscription_code'),
    service.from('workspaces').select('id, name'),
    listAllAuthUsers(service),
  ])

  const workspaceName = new Map((workspaces.data ?? []).map((workspace) => [workspace.id, workspace.name]))
  const emailById = new Map(users.map((user) => [user.id, user.email]))
  const rows = transactions.data ?? []
  const paid = rows.filter((row) => row.status === 'success')
  const monthStart = new Date(Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1)).getTime()

  const subs = subscriptions.data ?? []
  const planPrices = Object.fromEntries(Object.keys(ENTITLEMENTS).map((key) => [key, 0]))
  const active = subs.filter((sub) => ['active', 'attention', 'non-renewing'].includes(sub.status) && sub.plan !== 'free')

  return NextResponse.json({
    summary: {
      collected: paid.reduce((sum, row) => sum + row.amount, 0),
      collectedThisMonth: paid.filter((row) => new Date(row.created_at).getTime() >= monthStart).reduce((sum, row) => sum + row.amount, 0),
      successful: paid.length,
      failed: rows.filter((row) => ['failed', 'abandoned', 'init_failed'].includes(row.status)).length,
      pending: rows.filter((row) => row.status === 'pending').length,
      activeSubscriptions: active.length,
      manualSubscriptions: active.filter((sub) => sub.last_reference?.startsWith('manual-')).length,
      atRisk: subs.filter((sub) => sub.status === 'attention' || sub.status === 'non-renewing').length,
      planPrices,
    },
    transactions: rows.map((row) => ({ ...row, workspace_name: workspaceName.get(row.workspace_id) ?? 'Deleted workspace', user_email: row.user_id ? emailById.get(row.user_id) ?? null : null })),
    subscriptions: subs.map((sub) => ({ ...sub, workspace_name: workspaceName.get(sub.workspace_id) ?? 'Deleted workspace', manual: !!sub.last_reference?.startsWith('manual-') })).filter((sub) => sub.plan !== 'free' || sub.status !== 'cancelled'),
  })
}
