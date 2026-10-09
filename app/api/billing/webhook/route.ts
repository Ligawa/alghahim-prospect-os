import { createHash } from 'node:crypto'
import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { activateFromReference } from '@/lib/billing'
import { isValidPaystackSignature, paystackConfigured } from '@/lib/paystack'

type WebhookPayload = {
  event: string
  data: {
    reference?: string
    status?: string
    next_payment_date?: string | null
    subscription_code?: string
    email_token?: string
    customer?: { customer_code?: string }
    subscription?: { subscription_code?: string; next_payment_date?: string | null }
  }
}

export async function POST(request: Request) {
  if (!paystackConfigured()) return NextResponse.json({ error: 'Not configured.' }, { status: 503 })
  const rawBody = await request.text()
  if (!isValidPaystackSignature(rawBody, request.headers.get('x-paystack-signature'))) {
    return NextResponse.json({ error: 'Invalid signature.' }, { status: 401 })
  }

  const payload = JSON.parse(rawBody) as WebhookPayload
  const service = createServiceClient()
  const eventKey = `${payload.event}:${createHash('sha256').update(rawBody).digest('hex')}`
  const { data: seen } = await service.from('billing_webhook_events').select('event_key').eq('event_key', eventKey).maybeSingle()
  if (seen) return NextResponse.json({ received: true, duplicate: true })

  const now = new Date().toISOString()
  const data = payload.data ?? {}
  const customerCode = data.customer?.customer_code
  const subscriptionCode = data.subscription_code ?? data.subscription?.subscription_code

  switch (payload.event) {
    case 'charge.success': {
      if (!data.reference) break
      const result = await activateFromReference(service, data.reference)
      if (!result.ok && customerCode) {
        await service.from('workspace_subscriptions').update({ status: 'active', updated_at: now }).eq('paystack_customer_code', customerCode)
      }
      break
    }
    case 'subscription.create':
      if (customerCode) {
        await service.from('workspace_subscriptions').update({
          status: 'active',
          paystack_subscription_code: subscriptionCode ?? null,
          paystack_email_token: data.email_token ?? null,
          current_period_end: data.next_payment_date ?? null,
          updated_at: now,
        }).eq('paystack_customer_code', customerCode)
      }
      break
    case 'invoice.update':
      if (subscriptionCode && data.status === 'success') {
        await service.from('workspace_subscriptions').update({ status: 'active', current_period_end: data.subscription?.next_payment_date ?? null, updated_at: now }).eq('paystack_subscription_code', subscriptionCode)
      }
      break
    case 'invoice.payment_failed':
      if (subscriptionCode) await service.from('workspace_subscriptions').update({ status: 'attention', updated_at: now }).eq('paystack_subscription_code', subscriptionCode)
      break
    case 'subscription.not_renew':
      if (subscriptionCode) await service.from('workspace_subscriptions').update({ status: 'non-renewing', updated_at: now }).eq('paystack_subscription_code', subscriptionCode)
      break
    case 'subscription.disable':
      if (subscriptionCode) await service.from('workspace_subscriptions').update({ plan: 'free', status: data.status === 'complete' ? 'completed' : 'cancelled', updated_at: now }).eq('paystack_subscription_code', subscriptionCode)
      break
  }

  await service.from('billing_webhook_events').insert({ event_key: eventKey, event: payload.event })
  return NextResponse.json({ received: true })
}
