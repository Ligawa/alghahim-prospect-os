/**
 * Admin workspace figures (11 Dec 2026 live check: seats showed 0 for
 * workspaces whose owner had no workspace_members row, and a pilot
 * subscription was labelled "Paystack payment").
 */
export function seatCount(memberCount: number, hasOwner: boolean): number {
  return Math.max(memberCount, hasOwner ? 1 : 0)
}

export type SubscriptionSourceInput = {
  status?: string | null
  provider?: string | null
  last_reference?: string | null
  paystack_subscription_code?: string | null
} | null | undefined

export function subscriptionSourceLabel(subscription: SubscriptionSourceInput): string {
  if (!subscription) return '—'
  if (subscription.last_reference?.startsWith('manual-')) return 'Manual override by admin'
  if (subscription.status === 'trial') return 'Free pilot'
  if (subscription.provider === 'payhero' || subscription.last_reference?.startsWith('pos-ph-')) return 'PayHero payment'
  if (subscription.paystack_subscription_code) return 'Paystack subscription (legacy)'
  return 'Payment'
}

/** Open = not finished and not cancelled. */
export const OPEN_TASK_STATUSES_EXCLUDED = ['done', 'completed', 'cancelled'] as const
