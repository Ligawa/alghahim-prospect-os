import { describe, expect, it } from 'vitest'
import { buildAdminReportHtml } from '@/lib/admin-report-pdf'

const totals = {
  revenueTotalKes: 4500, revenue30dKes: 1500, successfulPayments: 1, workspaces: 6,
  profiles: 10, trials: 2, pastDue: 0, suspended: 0, subscriptions: 6,
  datasetBusinesses: 329893, datasetWithEmail: 94000, datasetWithPhone: 292000,
  activityEvents7d: 42, salesInquiries: 2, formSubmissions: 2,
}
const sections = [
  { heading: 'Totals', source: 'exact head counts', rows: [totals] },
  { heading: 'Revenue by day (30d)', source: 'billing_transactions', rows: [
    { date: '2026-12-15', revenueKes: 0, payments: 0 },
    { date: '2026-12-16', revenueKes: 1500, payments: 1 },
  ] },
  { heading: 'Subscriptions by plan', source: 'workspace_subscriptions', rows: [
    { plan: 'starter', active: 1, trial: 2, pastDue: 0, suspended: 0, other: 1, total: 4 },
  ] },
  { heading: 'Dataset by country', source: 'imported_businesses', rows: [
    { country: 'Kenya', businesses: 228105 },
    { country: '<script>alert(1)</script>', businesses: 5 },
  ] },
]
const html = buildAdminReportHtml({
  title: 'Admin Analytics Report', report: 'analytics', sections,
  generatedAt: '2026-12-16T09:38:00.000Z', totals,
})

describe('admin analytics PDF report (16 Dec 2026 redesign)', () => {
  it('has branded header, KPI cards, charts and page footer', () => {
    expect(html).toContain('Prospect OS · Alghahim Africa Ltd')
    expect(html).toContain('class="kpis"')
    expect(html).toContain('KES 1,500')
    expect(html).toContain('class="daily"')
    expect(html).toContain('class="bar-row"')
    expect(html).toContain('counter(page)')
    expect(html).toContain('Confidential — internal use')
  })
  it('humanises headers and formats numbers/dates, no raw keys', () => {
    expect(html).toContain('Revenue (KES)')
    expect(html).toContain('228,105')
    expect(html).toContain('16 Dec 2026')
    expect(html).not.toContain('revenueKes</th>')
    expect(html).not.toContain('datasetBusinesses</th>')
  })
  it('renders totals as aligned metrics, not one wide row', () => {
    expect(html).toContain('class="metrics-wrap"')
    expect(html).toContain('Dataset businesses')
  })
  it('escapes untrusted cell values', () => {
    expect(html).not.toContain('<script>alert(1)</script>')
    expect(html).toContain('&lt;script&gt;')
  })
  it('handles empty sections honestly', () => {
    const empty = buildAdminReportHtml({
      title: 'Subscriptions Report', report: 'subscriptions',
      sections: [{ heading: 'Subscriptions', source: 'workspace_subscriptions', rows: [] }],
      generatedAt: '2026-12-16T09:38:00.000Z',
    })
    expect(empty).toContain('No records.')
    expect(empty).toContain('class="kpis"')
  })
})
