import { requireAdminApi } from '@/lib/admin-auth'
import { getAdminAnalytics } from '@/lib/admin-analytics'
import { recordAuditEvent } from '@/lib/audit'

/**
 * Admin exports (Wilson, 11 Dec 2026): CSV, Excel (.xls SpreadsheetML)
 * and PDF (print-ready HTML the browser saves as PDF). Same verified
 * figures as the on-screen analytics — one data source, getAdminAnalytics.
 * ?report=analytics|subscriptions|transactions&format=csv|xls|pdf
 */
function csvEscape(value: unknown) {
  const text = String(value ?? '')
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}
function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return ''
  const headers = Object.keys(rows[0])
  return [headers.join(','), ...rows.map((row) => headers.map((h) => csvEscape(row[h])).join(','))].join('\n')
}
function toXls(title: string, rows: Record<string, unknown>[]) {
  const headers = rows.length ? Object.keys(rows[0]) : []
  const cell = (v: unknown) => `<Cell><Data ss:Type="${typeof v === 'number' ? 'Number' : 'String'}">${String(v ?? '').replace(/[<>&]/g, '')}</Data></Cell>`
  return `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${title}"><Table><Row>${headers.map(cell).join('')}</Row>${rows.map((row) => `<Row>${headers.map((h) => cell(row[h])).join('')}</Row>`).join('')}</Table></Worksheet></Workbook>`
}
function toPdfHtml(title: string, sections: { heading: string; source: string; rows: Record<string, unknown>[] }[], generatedAt: string) {
  const table = (rows: Record<string, unknown>[]) => rows.length
    ? `<table><thead><tr>${Object.keys(rows[0]).map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((row) => `<tr>${Object.values(row).map((v) => `<td>${String(v ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table>`
    : '<p>No data.</p>'
  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>body{font-family:Arial,sans-serif;margin:32px;color:#111}h1{color:#c2410c}table{border-collapse:collapse;margin:8px 0 24px}th,td{border:1px solid #ddd;padding:6px 10px;text-align:left;font-size:13px}th{background:#fff7ed}.src{color:#666;font-size:12px}</style></head><body onload="window.print()"><h1>Prospect OS — ${title}</h1><p>Generated ${generatedAt} · Alghahim Africa Ltd · Figures verified against live database tables.</p>${sections.map((s) => `<h2>${s.heading}</h2><p class="src">Source: ${s.source}</p>${table(s.rows)}`).join('')}</body></html>`
}

export async function GET(request: Request) {
  const auth = await requireAdminApi('exports')
  if ('error' in auth) return auth.error
  const params = new URL(request.url).searchParams
  const report = params.get('report') ?? 'analytics'
  const format = params.get('format') ?? 'csv'
  const analytics = await getAdminAnalytics(auth.service)

  let sections: { heading: string; source: string; rows: Record<string, unknown>[] }[] = []
  if (report === 'subscriptions') {
    const { data } = await auth.service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, trial_ends_at, grace_ends_at, billing_phone, provider, last_payment_at').order('updated_at', { ascending: false }).limit(5000)
    sections = [{ heading: 'Subscriptions', source: 'workspace_subscriptions', rows: (data ?? []) as Record<string, unknown>[] }]
  } else if (report === 'transactions') {
    const { data } = await auth.service.from('billing_transactions').select('reference, workspace_id, plan, amount, currency, status, provider, mpesa_receipt, created_at').order('created_at', { ascending: false }).limit(5000)
    sections = [{ heading: 'Billing transactions (amount in cents)', source: 'billing_transactions', rows: (data ?? []) as Record<string, unknown>[] }]
  } else {
    sections = [
      { heading: 'Totals', source: analytics.sources.totals, rows: [analytics.totals] },
      { heading: 'Revenue by day (30d)', source: analytics.sources.revenueByDay, rows: analytics.revenueByDay },
      { heading: 'Subscriptions by plan', source: analytics.sources.subscriptionsByPlan, rows: analytics.subscriptionsByPlan },
      { heading: 'Subscriptions by status', source: analytics.sources.subscriptionsByStatus, rows: analytics.subscriptionsByStatus },
      { heading: 'Workspace signups by day (30d)', source: analytics.sources.signupsByDay, rows: analytics.signupsByDay },
      { heading: 'Form submissions by day (30d)', source: analytics.sources.formsByDay, rows: analytics.formsByDay },
      { heading: 'Dataset by country', source: analytics.sources.datasetCountries, rows: analytics.datasetCountries },
    ]
  }

  await recordAuditEvent(auth.service, { actorId: auth.user.id, eventType: 'admin_export', metadata: { report, format } })
  const stamp = analytics.generatedAt.slice(0, 10)
  if (format === 'pdf') {
    return new Response(toPdfHtml(`Admin ${report} report`, sections, analytics.generatedAt), { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }
  if (format === 'xls') {
    return new Response(toXls(report, sections.flatMap((s) => s.rows)), { headers: { 'Content-Type': 'application/vnd.ms-excel', 'Content-Disposition': `attachment; filename="prospect-os-${report}-${stamp}.xls"` } })
  }
  const csv = sections.map((s) => `# ${s.heading}\n# Source: ${s.source}\n${toCsv(s.rows)}`).join('\n\n')
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="prospect-os-${report}-${stamp}.csv"` } })
}
