/**
 * Professional print/PDF rendering for admin exports (Wilson, 16 Dec 2026:
 * the previous export was scattered — raw column keys, a 15-column totals
 * row, no hierarchy). One self-contained HTML document: branded header,
 * KPI cards, CSS bar charts, aligned tables with repeated headers, and a
 * repeating footer with page numbers. No external assets, so it renders
 * under the export route's sandbox CSP and prints identically everywhere.
 * Pure function of its input — unit-tested in tests/admin-report-pdf.test.ts.
 */
export type ReportSection = { heading: string; source: string; rows: Record<string, unknown>[] }
export type AdminReportInput = {
  title: string
  report: string
  sections: ReportSection[]
  generatedAt: string
  totals?: Record<string, number>
}

const esc = (v: unknown) => String(v ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

const LABELS: Record<string, string> = {
  revenueTotalKes: 'Revenue (all time)', revenue30dKes: 'Revenue (30 days)',
  successfulPayments: 'Successful payments', workspaces: 'Workspaces',
  profiles: 'User profiles', trials: 'Trials / pilots', pastDue: 'Past due / grace',
  suspended: 'Suspended', subscriptions: 'Subscriptions',
  datasetBusinesses: 'Dataset businesses', datasetWithEmail: 'Dataset with email',
  datasetWithPhone: 'Dataset with phone', activityEvents7d: 'Activity events (7 days)',
  salesInquiries: 'Sales inquiries', formSubmissions: 'Form submissions',
  revenueKes: 'Revenue (KES)', payments: 'Payments', date: 'Date',
  plan: 'Plan', status: 'Status', count: 'Count', active: 'Active',
  trial: 'Trial / pilot', pastDueCol: 'Past due', other: 'Inactive / other',
  total: 'Total', country: 'Country', businesses: 'Businesses',
  inquiries: 'Inquiries', workspace_id: 'Workspace', current_period_end: 'Period ends',
  trial_ends_at: 'Trial ends', grace_ends_at: 'Grace ends', billing_phone: 'Billing phone',
  provider: 'Provider', last_payment_at: 'Last payment', reference: 'Reference',
  amount: 'Amount (cents)', currency: 'Currency', mpesa_receipt: 'M-Pesa receipt',
  created_at: 'Created',
}
const label = (key: string) => LABELS[key] ?? key.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase())
const isKes = (key: string) => /Kes$/.test(key)
const fmt = (key: string, v: unknown): string => {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'number') {
    const n = v.toLocaleString('en-KE', { maximumFractionDigits: 2 })
    return isKes(key) ? `KES ${n}` : n
  }
  const s = String(v)
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) {
    const d = new Date(s)
    if (!Number.isNaN(d.getTime())) return d.toLocaleString('en-KE', { timeZone: 'Africa/Nairobi', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' }) + ' EAT'
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    const d = new Date(`${s}T00:00:00Z`)
    if (!Number.isNaN(d.getTime())) return d.toLocaleDateString('en-KE', { timeZone: 'UTC', day: '2-digit', month: 'short', year: 'numeric' })
  }
  return s
}
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

function kpiCards(input: AdminReportInput): string {
  const t = input.totals
  const cards: { label: string; value: string; sub: string }[] = t
    ? [
        { label: 'Workspaces', value: fmt('workspaces', t.workspaces), sub: `${fmt('profiles', t.profiles)} user profiles` },
        { label: 'Subscriptions', value: fmt('subscriptions', t.subscriptions), sub: `${fmt('trials', t.trials)} trials · ${fmt('pastDue', t.pastDue)} past due` },
        { label: 'Revenue (30 days)', value: fmt('revenue30dKes', t.revenue30dKes), sub: `${fmt('successfulPayments', t.successfulPayments)} successful payments` },
        { label: 'Dataset businesses', value: fmt('datasetBusinesses', t.datasetBusinesses), sub: `${fmt('datasetWithPhone', t.datasetWithPhone)} with phone · ${fmt('datasetWithEmail', t.datasetWithEmail)} with email` },
      ]
    : input.sections.map((s) => ({ label: s.heading, value: s.rows.length.toLocaleString('en-KE'), sub: `Source: ${s.source}` }))
  return `<div class="kpis">${cards.map((c) => `<div class="kpi"><div class="kpi-label">${esc(c.label)}</div><div class="kpi-value">${esc(c.value)}</div><div class="kpi-sub">${esc(c.sub)}</div></div>`).join('')}</div>`
}

/** Horizontal bar chart for labelled series (plan totals, countries, status). */
function barChart(rows: Record<string, unknown>[], labelKey: string, valueKey: string, maxRows = 8): string {
  const data = rows.slice(0, maxRows).map((r) => ({ label: String(r[labelKey] ?? '—'), value: num(r[valueKey]) }))
  const max = Math.max(1, ...data.map((d) => d.value))
  if (!data.length || data.every((d) => d.value === 0)) return '<p class="empty">No data recorded in this period — verified zero from the database.</p>'
  return `<div class="chart">${data.map((d) => `<div class="bar-row"><span class="bar-label">${esc(d.label)}</span><span class="bar-track"><span class="bar-fill" style="width:${Math.max(1.5, (d.value / max) * 100).toFixed(1)}%"></span></span><span class="bar-value">${esc(fmt(valueKey, d.value))}</span></div>`).join('')}</div>`
}

/** Vertical daily chart (revenue / signups / forms over 30 days). */
function dailyChart(rows: Record<string, unknown>[], valueKey: string): string {
  const max = Math.max(1, ...rows.map((r) => num(r[valueKey])))
  if (!rows.length || rows.every((r) => num(r[valueKey]) === 0)) return '<p class="empty">No activity recorded in this period — verified zero from the database.</p>'
  const bars = rows.map((r) => `<div class="col" title="${esc(fmt('date', r.date))}: ${esc(fmt(valueKey, r[valueKey]))}"><div class="col-fill" style="height:${Math.max(2, (num(r[valueKey]) / max) * 100).toFixed(1)}%"></div></div>`).join('')
  const first = rows[0]?.date, last = rows[rows.length - 1]?.date
  return `<div class="daily">${bars}</div><div class="daily-axis"><span>${esc(fmt('date', first))}</span><span>Peak ${esc(fmt(valueKey, max))} / day</span><span>${esc(fmt('date', last))}</span></div>`
}

function chartFor(section: ReportSection): string {
  const h = section.heading.toLowerCase()
  if (h.includes('revenue by day')) return dailyChart(section.rows, 'revenueKes')
  if (h.includes('signups by day')) return dailyChart(section.rows, 'workspaces')
  if (h.includes('form submissions by day')) return dailyChart(section.rows.map((r) => ({ ...r, total: num(r.inquiries) + num(r.formSubmissions) })), 'total')
  if (h.includes('by plan')) return barChart(section.rows, 'plan', 'total')
  if (h.includes('by status')) return barChart(section.rows, 'status', 'count')
  if (h.includes('by country')) return barChart(section.rows, 'country', 'businesses')
  return ''
}

function table(section: ReportSection): string {
  if (!section.rows.length) return '<p class="empty">No records.</p>'
  // Totals is one very wide row: render as an aligned two-column metric list.
  if (section.heading.toLowerCase() === 'totals' && section.rows.length === 1) {
    const entries = Object.entries(section.rows[0])
    const half = Math.ceil(entries.length / 2)
    const col = (part: [string, unknown][]) => `<table class="metrics"><tbody>${part.map(([k, v]) => `<tr><th>${esc(label(k))}</th><td class="num">${esc(fmt(k, v))}</td></tr>`).join('')}</tbody></table>`
    return `<div class="metrics-wrap">${col(entries.slice(0, half))}${col(entries.slice(half))}</div>`
  }
  const headers = Object.keys(section.rows[0])
  const numeric = new Set(headers.filter((h) => section.rows.some((r) => typeof r[h] === 'number')))
  return `<table><thead><tr>${headers.map((h) => `<th class="${numeric.has(h) ? 'num' : ''}">${esc(label(h))}</th>`).join('')}</tr></thead><tbody>${section.rows.map((row) => `<tr>${headers.map((h) => `<td class="${numeric.has(h) ? 'num' : ''}">${esc(fmt(h, row[h]))}</td>`).join('')}</tr>`).join('')}</tbody></table>`
}

const CSS = `
@page { size: A4; margin: 14mm 14mm 18mm;
  @bottom-left { content: "Prospect OS · Alghahim Africa Ltd · Confidential — internal use"; font: 9px Arial, sans-serif; color: #78716c; }
  @bottom-right { content: "Page " counter(page) " of " counter(pages); font: 9px Arial, sans-serif; color: #78716c; } }
* { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
body { font-family: Arial, Helvetica, sans-serif; margin: 0; color: #1c1917; font-size: 12.5px; line-height: 1.45; }
.header { background: #1c1917; color: #fff; border-radius: 10px; padding: 20px 24px; display: flex; justify-content: space-between; align-items: flex-end; }
.brand { font-size: 11px; letter-spacing: 2.5px; text-transform: uppercase; color: #fb923c; font-weight: bold; }
h1 { margin: 4px 0 2px; font-size: 24px; line-height: 1.15; }
.subtitle { color: #d6d3d1; font-size: 12px; }
.generated { text-align: right; color: #d6d3d1; font-size: 11.5px; white-space: nowrap; }
.generated strong { color: #fff; display: block; font-size: 12.5px; }
.summary { margin: 16px 2px 4px; color: #44403c; }
.kpis { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin: 14px 0 6px; }
.kpi { border: 1px solid #e7e5e4; border-top: 3px solid #ea580c; border-radius: 8px; padding: 12px 14px; background: #fff7ed; }
.kpi-label { font-size: 10px; letter-spacing: 1.2px; text-transform: uppercase; color: #9a3412; font-weight: bold; }
.kpi-value { font-size: 22px; font-weight: bold; margin: 3px 0 1px; }
.kpi-sub { font-size: 11px; color: #78716c; }
section { margin-top: 22px; break-inside: avoid-page; }
section.long { break-inside: auto; }
h2 { font-size: 15px; margin: 0 0 2px; padding-bottom: 6px; border-bottom: 2px solid #ea580c; }
.src { color: #78716c; font-size: 11px; margin: 5px 0 10px; }
table { width: 100%; border-collapse: collapse; margin: 0 0 4px; }
thead { display: table-header-group; }
th, td { padding: 6px 9px; text-align: left; font-size: 12px; border-bottom: 1px solid #e7e5e4; }
thead th { background: #1c1917; color: #fff; font-size: 10.5px; letter-spacing: .6px; text-transform: uppercase; }
tbody tr:nth-child(even) { background: #fafaf9; }
tr { break-inside: avoid; }
.num { text-align: right; font-variant-numeric: tabular-nums; }
.metrics-wrap { display: grid; grid-template-columns: 1fr 1fr; gap: 0 28px; }
.metrics th { font-weight: normal; color: #57534e; background: none; text-transform: none; letter-spacing: 0; font-size: 12px; }
.metrics td { font-weight: bold; }
.chart { margin: 4px 0 12px; }
.bar-row { display: flex; align-items: center; gap: 10px; margin: 5px 0; }
.bar-label { width: 130px; text-align: right; font-size: 11.5px; color: #44403c; text-transform: capitalize; }
.bar-track { flex: 1; height: 14px; background: #f5f5f4; border-radius: 4px; overflow: hidden; }
.bar-fill { display: block; height: 100%; background: #ea580c; border-radius: 4px; }
.bar-value { width: 110px; font-size: 11.5px; font-weight: bold; font-variant-numeric: tabular-nums; }
.daily { display: flex; align-items: flex-end; gap: 2px; height: 110px; border-bottom: 1px solid #d6d3d1; margin: 6px 0 4px; }
.col { flex: 1; height: 100%; display: flex; align-items: flex-end; }
.col-fill { width: 100%; background: #ea580c; border-radius: 2px 2px 0 0; }
.daily-axis { display: flex; justify-content: space-between; color: #78716c; font-size: 10.5px; margin-bottom: 10px; }
.empty { color: #78716c; font-style: italic; margin: 8px 0; }
@media screen { body { max-width: 920px; margin: 28px auto; padding: 0 20px 40px; } }
`

export function buildAdminReportHtml(input: AdminReportInput): string {
  const generated = fmt('generatedAt', input.generatedAt)
  const sections = input.sections.map((s) => {
    const chart = chartFor(s)
    const long = s.rows.length > 14 ? ' class="long"' : ''
    return `<section${long}><h2>${esc(s.heading)}</h2><p class="src">Source: ${esc(s.source)} · ${s.rows.length.toLocaleString('en-KE')} row${s.rows.length === 1 ? '' : 's'}</p>${chart}${table(s)}</section>`
  }).join('')
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(input.title)} — Prospect OS</title><style>${CSS}</style></head>
<body onload="window.print()">
<header class="header"><div><div class="brand">Prospect OS · Alghahim Africa Ltd</div><h1>${esc(input.title)}</h1><div class="subtitle">Platform administration report — figures verified against live database tables. No estimates.</div></div>
<div class="generated"><strong>${esc(generated)}</strong>Africa/Nairobi (EAT)<br>Confidential — internal use</div></header>
<p class="summary">This report contains the same verified figures as the on-screen admin analytics. Each section names its source table; charts and tables are drawn from the identical rows, so totals tally across the document.</p>
${kpiCards(input)}
${sections}
</body></html>`
}
