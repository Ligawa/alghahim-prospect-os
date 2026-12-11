import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { BILLING_CONFIG, PLANS, planPriceFor } from '@/lib/billing-plans'

const source = (path: string) => readFileSync(path, 'utf8')

describe('landing page pricing matches the pricing page (Wilson, 12 Dec 2026)', () => {
  it('both pages render the same shared PricingPlans component', () => {
    expect(source('components/marketing/landing-page.tsx')).toContain('<PricingPlans />')
    expect(source('app/pricing/page.tsx')).toContain('<PricingPlans />')
  })

  it('pricing cards derive every amount from the single billing config', () => {
    const pricing = source('components/marketing/pricing-plans.tsx')
    expect(pricing).toContain("from '@/lib/billing-plans'")
    expect(pricing).toContain('planPriceFor(plan.key, { founding: true })')
    expect(pricing).toContain("planPriceFor(plan.key, { founding: true, period: 'annual' })")
    // No hard-coded plan amounts that could drift from checkout.
    for (const amount of ['1499', '1,499', '1199', '1,199', '2999', '2,999', '2399', '2,399', '5999', '5,999', '4799', '4,799']) {
      expect(pricing).not.toContain(amount)
      expect(source('components/marketing/landing-page.tsx')).not.toContain(amount)
    }
  })

  it('founding and annual prices are the agreed amounts', () => {
    expect(PLANS.starter.monthlyPrice).toBe(1499)
    expect(PLANS.growth.monthlyPrice).toBe(2999)
    expect(PLANS.professional.monthlyPrice).toBe(5999)
    expect(planPriceFor('starter', { founding: true }).amount).toBe(1199)
    expect(planPriceFor('growth', { founding: true }).amount).toBe(2399)
    expect(planPriceFor('professional', { founding: true }).amount).toBe(4799)
    expect(planPriceFor('starter', { founding: true, period: 'annual' }).amount).toBe(11990)
    expect(planPriceFor('growth', { founding: true, period: 'annual' }).amount).toBe(23990)
    expect(planPriceFor('professional', { founding: true, period: 'annual' }).amount).toBe(47990)
    expect(BILLING_CONFIG.founding.discountPercent).toBe(20)
    expect(BILLING_CONFIG.founding.discountMonths).toBe(3)
    expect(BILLING_CONFIG.pilotDays).toBe(28)
  })
})

describe('landing page content', () => {
  const landing = source('components/marketing/landing-page.tsx')

  it('covers the dataset, workflow, features, FAQ and contact routes', () => {
    for (const text of [
      '150,000+',
      'Kenya',
      'Uganda',
      'Tanzania',
      'Rwanda',
      'Ethiopia',
      'South Sudan',
      'Burundi',
      'Search a real market',
      'Save only the right prospects',
      'Turn replies into meetings',
      'Work the pipeline to a decision',
      'Live chat and support tickets',
      'LinkedIn',
      'Slack alerts',
      'info@alghahim.co.ke',
      'https://wa.me/254716319763',
      '/images/prospect-os-prospecting.svg',
      '/images/prospect-os-overview.svg',
    ]) {
      expect(landing).toContain(text)
    }
  })

  it('makes no customer, revenue or popularity claims', () => {
    for (const claim of ['Most popular', 'paying customers', 'trusted by', 'revenue generated', 'guaranteed leads']) {
      expect(landing.toLowerCase()).not.toContain(claim.toLowerCase())
      expect(source('components/marketing/pricing-plans.tsx').toLowerCase()).not.toContain(claim.toLowerCase())
    }
  })

  it('has accessible structure and SEO metadata', () => {
    expect(landing).toContain('aria-labelledby="dataset-heading"')
    expect(landing).toContain('aria-labelledby="workflow-heading"')
    expect(landing).toContain('aria-labelledby="pricing-heading"')
    expect(landing).toContain('aria-labelledby="faq-heading"')
    const page = source('app/page.tsx')
    expect(page).toContain('openGraph')
    expect(page).toContain('canonical')
    expect(page).toContain('150,000+ East African business records')
  })
})
