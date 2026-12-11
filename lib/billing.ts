import type { SupabaseClient } from '@supabase/supabase-js'
import { BILLING_CURRENCY, PLANS, findCustomerSubscription, isPlanKey, toSubunit, verifyTransaction } from '@/lib/paystack'

export type ActivationResult = { ok: true; workspaceId: string } | { ok: false; reason: string }

export async function activateFromReference(service: SupabaseClient, reference: string): Promise<ActivationResult> {
  const full = await service.from('billing_transactions').select('workspace_id, plan, status, amount, provider').eq('reference', reference).maybeSingle()
  const pending = (full.error
    ? (await service.from('billing_transactions').select('workspace_id, plan, status, amount').eq('reference', reference).maybeSingle()).data
    : full.data) as { workspace_id: string; plan: string; status: string; amount: number | null; provider?: string | null } | null
  if (!pending || !isPlanKey(pending.plan)) return { ok: false, reason: 'Unknown billing reference.' }
  if (pending.provider && pending.provider !== 'paystack') return { ok: false, reason: 'This payment is handled by another provider.' }

  const transaction = await verifyTransaction(reference)
  if (transaction.status !== 'success') {
    await service.from('billing_transactions').update({ status: transaction.status, updated_at: new Date().toISOString() }).eq('reference', reference)
    return { ok: false, reason: `Payment ${transaction.status}.` }
  }

  // Compare against the amount snapshot taken at checkout so a later price
  // change cannot strand an already-paid legacy transaction.
  const expectedAmount = typeof pending.amount === 'number' && pending.amount > 0 ? pending.amount : toSubunit(PLANS[pending.plan].monthlyPrice)
  if (transaction.currency !== BILLING_CURRENCY || transaction.amount < expectedAmount) {
    await service.from('billing_transactions').update({ status: 'amount_mismatch', updated_at: new Date().toISOString() }).eq('reference', reference)
    return { ok: false, reason: 'Payment amount did not match the selected plan.' }
  }

  const planId = transaction.plan_object?.id
  const subscription = planId ? await findCustomerSubscription(transaction.customer.id, planId).catch(() => null) : null
  const now = new Date().toISOString()

  await service.from('workspace_subscriptions').upsert({
    workspace_id: pending.workspace_id,
    plan: pending.plan,
    status: 'active',
    paystack_customer_code: transaction.customer.customer_code,
    paystack_subscription_code: subscription?.subscription_code ?? null,
    paystack_email_token: subscription?.email_token ?? null,
    current_period_end: subscription?.next_payment_date ?? null,
    last_reference: reference,
    updated_at: now,
  })
  await service.from('billing_transactions').update({ status: 'success', updated_at: now }).eq('reference', reference)
  const { data: membership } = await service.from('workspace_members').select('user_id').eq('workspace_id', pending.workspace_id).eq('role', 'workspace_admin').limit(1).maybeSingle()
  if (membership?.user_id) {
    const { data: account } = await service.auth.admin.getUserById(membership.user_id)
    if (account.user) await service.auth.admin.updateUserById(membership.user_id, { app_metadata: { ...account.user.app_metadata, payment_status: 'paid', paid_plan: pending.plan, paid_at: now } })
  }
  return { ok: true, workspaceId: pending.workspace_id }
}
