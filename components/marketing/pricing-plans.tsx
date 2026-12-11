import Link from 'next/link'
import { Check } from 'lucide-react'
import { BILLING_CURRENCY, PLANS } from '@/lib/paystack'

const HIGHLIGHTED_PLAN = 'growth'

function formatPrice(amount: number) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: BILLING_CURRENCY, maximumFractionDigits: 0 }).format(amount)
}

export function PricingPlans() {
  const plans = Object.values(PLANS)
  return (
    <div className="grid gap-6 lg:grid-cols-4">
      {plans.map((plan) => {
        const highlighted = plan.key === HIGHLIGHTED_PLAN
        return (
          <article
            key={plan.key}
            className={`flex flex-col rounded-2xl border p-6 ${highlighted ? 'border-primary bg-primary text-primary-foreground shadow-xl shadow-primary/20' : 'border-border bg-card text-card-foreground'}`}
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              {highlighted && <span className="rounded-full bg-accent px-2.5 py-0.5 text-xs font-medium text-accent-foreground">Most popular</span>}
            </div>
            <p className={`mt-2 text-sm leading-relaxed ${highlighted ? 'text-primary-foreground/80' : 'text-muted-foreground'}`}>{plan.tagline}</p>
            <p className="mt-6 flex flex-wrap items-baseline gap-x-2 gap-y-1">
              <span className="text-3xl font-semibold tracking-tight">{formatPrice(Math.round(plan.monthlyPrice * 0.8))}</span>
              <span className={`text-base line-through ${highlighted ? 'text-primary-foreground/60' : 'text-muted-foreground'}`}>{formatPrice(plan.monthlyPrice)}</span>
              <span className={`text-sm ${highlighted ? 'text-primary-foreground/70' : 'text-muted-foreground'}`}>/ month</span>
            </p>
            <p className={`mt-1 text-xs font-medium ${highlighted ? 'text-accent' : 'text-primary'}`}>Founding offer: 20% off your first 3 months, price locked 12 months.</p>
            <ul className="mt-6 flex flex-1 flex-col gap-3 text-sm">
              {plan.features.map((feature) => (
                <li key={feature} className="flex gap-2.5">
                  <Check aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${highlighted ? 'text-accent' : 'text-primary'}`} />
                  <span>{feature}</span>
                </li>
              ))}
            </ul>
            <Link
              href={`/signup?plan=${plan.key}`}
              className={`mt-8 inline-flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium transition-opacity hover:opacity-90 ${highlighted ? 'bg-primary-foreground text-primary' : 'bg-primary text-primary-foreground'}`}
            >
              Create account & pay
            </Link>
          </article>
        )
      })}
      <article className="flex flex-col rounded-2xl border border-dashed border-border bg-muted/50 p-6">
        <h3 className="text-lg font-semibold text-foreground">Enterprise</h3>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">For banks, insurers and large field sales teams with custom needs.</p>
        <p className="mt-6 text-3xl font-semibold tracking-tight text-foreground">Custom</p>
        <ul className="mt-6 flex flex-1 flex-col gap-3 text-sm text-foreground">
          {['Everything in Professional', 'Custom lead sources and data imports', 'Dedicated onboarding and training', 'Invoice billing and SLA'].map((feature) => (
            <li key={feature} className="flex gap-2.5">
              <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>
        <Link href="/contact?plan=enterprise" className="mt-8 inline-flex h-10 items-center justify-center rounded-md border border-border bg-card px-4 text-sm font-medium text-foreground hover:bg-muted">
          Talk to sales
        </Link>
      </article>
    </div>
  )
}
