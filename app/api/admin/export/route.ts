import { requireAdminApi } from '@/lib/admin-auth'
import { getAdminAnalytics } from '@/lib/admin-analytics'
import { buildAdminReportHtml } from '@/lib/admin-report-pdf'
import { recordAuditEvent } from '@/lib/audit'
import { csvCell, escapeHtml, maskPhone, maskReceipt } from '@/lib/export-safety'

/**
 * Admin exports (Wilson, 11 Dec 2026): CSV, Excel (.xls SpreadsheetML)
 * and PDF (print-ready HTML the browser saves as PDF). Same verified
 * figures as the on-screen analytics — one data source, getAdminAnalytics.
 * PDF layout lives in lib/admin-report-pdf.ts (16 Dec 2026 redesign:
 * branded header, KPI cards, charts, aligned tables, page footer).
 * ?report=analytics|subscriptions|transactions&format=csv|xls|pdf
 */
function toCsv(rows: Record<string, unknown>[]) {
  if (!rows.length) return ''
  const headers = Object.keys(rows[0])
  return [headers.join(','), ...rows.map((row) => headers.map((h) => csvCell(row[h])).join(','))].join('\n')
}
function toXls(title: string, rows: Record<string, unknown>[]) {
  const headers = rows.length ? Object.keys(rows[0]) : []
  const cell = (v: unknown) => `<Cell><Data ss:Type="${typeof v === 'number' ? 'Number' : 'String'}">${escapeHtml(typeof v === 'number' ? v : csvCell(v).replace(/^"|"$/g, ''))}</Data></Cell>`
  return `<?xml version="1.0"?><?mso-application progid="Excel.Sheet"?><Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"><Worksheet ss:Name="${title}"><Table><Row>${headers.map(cell).join('')}</Row>${rows.map((row) => `<Row>${headers.map((h) => cell(row[h])).join('')}</Row>`).join('')}</Table></Worksheet></Workbook>`
}

export async function GET(request: Request) {
  const auth = await requireAdminApi('exports')
  if ('error' in auth) return auth.error
  const params = new URL(request.url).searchParams
  // H3: allow-list both params — they reach titles, filenames and HTML.
  const reportParam = params.get('report') ?? 'analytics'
  const formatParam = params.get('format') ?? 'csv'
  if (!['analytics', 'subscriptions', 'transactions'].includes(reportParam) || !['csv', 'xls', 'pdf'].includes(formatParam)) {
    return Response.json({ error: 'Unknown report or format.' }, { status: 400 })
  }
  const report = reportParam
  const format = formatParam
  const analytics = await getAdminAnalytics(auth.service)

  let sections: { heading: string; source: string; rows: Record<string, unknown>[] }[] = []
  if (report === 'subscriptions') {
    const { data } = await auth.service.from('workspace_subscriptions').select('workspace_id, plan, status, current_period_end, trial_ends_at, grace_ends_at, billing_phone, provider, last_payment_at').order('updated_at', { ascending: false }).limit(5000)
    sections = [{ heading: 'Subscriptions', source: 'workspace_subscriptions', rows: ((data ?? []) as Record<string, unknown>[]).map((row) => auth.role === 'owner' ? row : { ...row, billing_phone: maskPhone(row.billing_phone) }) }]
  } else if (report === 'transactions') {
    const { data } = await auth.service.from('billing_transactions').select('reference, workspace_id, plan, amount, currency, status, provider, mpesa_receipt, created_at').order('created_at', { ascending: false }).limit(5000)
    sections = [{ heading: 'Billing transactions (amount in cents)', source: 'billing_transactions', rows: ((data ?? []) as Record<string, unknown>[]).map((row) => auth.role === 'owner' ? row : { ...row, mpesa_receipt: maskReceipt(row.mpesa_receipt), reference: maskReceipt(row.reference) }) }]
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
    const titles: Record<string, string> = { analytics: 'Admin Analytics Report', subscriptions: 'Subscriptions Report', transactions: 'Billing Transactions Report' }
    const html = buildAdminReportHtml({
      title: titles[report],
      report,
      sections,
      generatedAt: analytics.generatedAt,
      totals: report === 'analytics' ? analytics.totals : undefined,
    })
    return new Response(html, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': "sandbox allow-modals; default-src 'none'; style-src 'unsafe-inline'", 'X-Content-Type-Options': 'nosniff' } })
  }
  if (format === 'xls') {
    return new Response(toXls(report, sections.flatMap((s) => s.rows)), { headers: { 'Content-Type': 'application/vnd.ms-excel', 'Content-Disposition': `attachment; filename="prospect-os-${report}-${stamp}.xls"` } })
  }
  const csv = sections.map((s) => `# ${s.heading}\n# Source: ${s.source}\n${toCsv(s.rows)}`).join('\n\n')
  return new Response(csv, { headers: { 'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="prospect-os-${report}-${stamp}.csv"` } })
}
