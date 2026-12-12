import { describe, expect, it } from 'vitest'
import { countByCountry, fetchAllRows } from '@/lib/admin-analytics'
import { planBreakdownKey, planDisplayLabel } from '@/lib/entitlements'
import { planPriceFor } from '@/lib/billing-plans'
import { submissionFields } from '@/components/admin/requests-view'

describe('live verification fixes 11 Dec 2026', () => {
  it('pages past the PostgREST 1,000-row cap so dataset-by-country tallies', async () => {
    const total = 51888
    const all = Array.from({ length: total }, (_, i) => ({ country: i < 994 ? 'Kenya' : i < 1000 ? 'Rwanda' : 'Uganda' }))
    const query = () => ({
      range: async (from: number, to: number) => ({ data: all.slice(from, to + 1), error: null }),
    })
    const rows = await fetchAllRows<{ country: string }>(query)
    expect(rows).toHaveLength(total)
    const byCountry = countByCountry(rows)
    expect(byCountry.reduce((sum, row) => sum + row.businesses, 0)).toBe(total)
    expect(byCountry.find((row) => row.country === 'Kenya')?.businesses).toBe(994)
  })

  it('labels trial subscriptions by their plan, not Free', () => {
    const trial = { plan: 'growth', status: 'trial', current_period_end: '2027-01-10T00:00:00Z', trial_ends_at: '2027-01-10T00:00:00Z' }
    expect(planDisplayLabel(trial, new Date('2026-12-11T00:00:00Z'))).toBe('Growth trial')
    expect(planBreakdownKey(trial, new Date('2026-12-11T00:00:00Z'))).toBe('growth_trial')
    expect(planDisplayLabel(null)).toBe('Free')
    expect(planBreakdownKey({ plan: 'growth', status: 'active', current_period_end: '2027-01-10T00:00:00Z' }, new Date('2026-12-11T00:00:00Z'))).toBe('growth')
  })

  it('annual founding price matches the displayed figure', () => {
    expect(planPriceFor('starter', { founding: true, period: 'annual' })).toEqual({ amount: 11990, baseAmount: 14990, discountPercent: 20, seats: 1, perSeatAmount: 1199 })
    expect(planPriceFor('starter', { founding: true })).toEqual({ amount: 1199, baseAmount: 1499, discountPercent: 20, seats: 1, perSeatAmount: 1199 })
    expect(planPriceFor('growth', { founding: true, period: 'annual' }).amount).toBe(23990)
  })

  it('formats form submissions as fields, not raw JSON', () => {
    const rows = submissionFields({
      id: 'x', form_id: 'f', workspace_id: 'w',
      values: { name: 'Amina', email: 'amina@example.co.ke', message: 'Hello', consent: true },
      visitor_email: 'amina@example.co.ke', source_url: 'https://example.co.ke/contact',
      created_at: '2026-12-11T10:00:00Z',
    })
    const labels = rows.map(([label]) => label)
    expect(labels).toContain('Name')
    expect(labels).toContain('Message')
    expect(labels).not.toContain('Id')
    expect(labels).not.toContain('Form id')
    expect(rows.find(([label]) => label === 'Consent')?.[1]).toBe('Yes')
    expect(rows.filter(([label]) => label === 'Email')).toHaveLength(1)
  })
})
