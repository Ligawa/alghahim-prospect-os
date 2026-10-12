import type { Metadata } from 'next'
import Link from 'next/link'
import { Check } from 'lucide-react'
import { createServiceClient } from '@/lib/supabase/server'
import { PLANS, isPlanKey } from '@/lib/paystack'
import { formatPlanPrice, hashInviteToken, resolveInviteState, type InviteRow } from '@/lib/onboarding'
import { SubscribeForm } from '@/components/subscribe-form'

export const metadata: Metadata = {
  title: 'Set up your account | Alghahim Prospect OS',
  robots: { index: false, follow: false },
}

export default async function SubscribePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params
  const service = createServiceClient()
  const { data: invite } = await service.from('onboarding_invites').select('id, workspace_id, owner_user_id, owner_email, owner_name, plan, status, expires_at').eq('token_hash', hashInviteToken(token)).maybeSingle<InviteRow>()

  if (!invite || !isPlanKey(invite.plan)) return <Shell title="This link is not valid" message="Check that you opened the full link from your email, or ask Alghahim Africa to send you a new one." />

  const [{ data: subscription }, { data: workspace }] = await Promise.all([
    service.from('workspace_subscriptions').select('status').eq('workspace_id', invite.workspace_id).maybeSingle(),
    service.from('workspaces').select('company_name').eq('id', invite.workspace_id).maybeSingle(),
  ])
  const state = resolveInviteState(invite, subscription?.status ?? null)

  if (state === 'revoked') return <Shell title="This link was cancelled" message="Ask Alghahim Africa to send you a new subscription link." />
  if (state === 'expired') return <Shell title="This link has expired" message="Subscription links are valid for 7 days. Ask Alghahim Africa to send you a new one." />
  if (state === 'paid') return <Shell title="Your subscription is active" message="Your workspace is ready. Sign in with your email and the password you created." action={{ href: '/login', label: 'Sign in' }} />

  const plan = PLANS[invite.plan]
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6 py-12">
      <div className="grid w-full max-w-4xl gap-6 md:grid-cols-[1fr_1fr]">
        <section className="rounded-3xl border border-border bg-card p-8">
          <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p>
          <h1 className="mt-3 text-balance text-3xl font-semibold">Welcome, {invite.owner_name}</h1>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">{workspace?.company_name ?? 'Your business'} is set up and waiting. Create your password and subscribe to activate your workspace.</p>
          <div className="mt-6 rounded-2xl border border-border bg-muted/30 p-5">
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="text-lg font-semibold">{plan.name} plan</h2>
              <p className="text-sm font-medium text-primary">{formatPlanPrice(plan.key)}</p>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{plan.tagline}</p>
            <ul className="mt-4 flex flex-col gap-2 text-sm">
              {plan.features.map((feature) => (
                <li key={feature} className="flex items-start gap-2"><Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" /><span>{feature}</span></li>
              ))}
            </ul>
          </div>
        </section>
        <section className="rounded-3xl border border-border bg-card p-8">
          <h2 className="text-xl font-semibold">{state === 'password_set' ? 'Complete your payment' : 'Create your password'}</h2>
          <p className="mb-6 mt-1 text-sm text-muted-foreground">{state === 'password_set' ? 'One step left before your workspace is activated.' : 'You will use this to sign in to your workspace.'}</p>
          <SubscribeForm token={token} needsPassword={state === 'ready'} email={invite.owner_email} />
        </section>
      </div>
    </main>
  )
}

function Shell({ title, message, action }: { title: string; message: string; action?: { href: string; label: string } }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p>
        <h1 className="mt-3 text-balance text-2xl font-semibold">{title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{message}</p>
        {action && <Link href={action.href} className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground">{action.label}</Link>}
        <p className="mt-6 text-xs text-muted-foreground">Need help? Email info@alghahim.co.ke</p>
      </div>
    </main>
  )
}
