import { formatMoney } from '@/lib/currency'
import { summarizePipeline } from '@/lib/report-utils'
import type { ReportingSummary } from '@/lib/reporting'

/**
 * Professional analytics report PDF (dependency-free, A4 Helvetica,
 * same approach as lib/receipt.ts). Client-safe: returns bytes for a
 * Blob download — the report download must be a real PDF, not HTML.
 * Pipeline value uses the workspace currency setting.
 */

const esc = (v: string) => v.replace(/\u00a0/g, ' ').replace(/[^\x20-\x7E]/g, '-').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
const label = (v: string) => v.replaceAll('_', ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function reportPdf(report: ReportingSummary, range: 1 | 7 | 30, currencyCode = 'KES'): Uint8Array {
  const title = range === 1 ? 'Daily activity report' : range === 7 ? 'Weekly activity report' : 'Monthly activity report'
  const { pipelineValue, byStage } = summarizePipeline(report.contacts, report.outcomes)
  const lines: string[] = []
  const text = (x: number, y: number, size: number, font: string, value: string, color = '0.11 0.10 0.09') =>
    lines.push(`${color} rg BT /${font} ${size} Tf ${x} ${y} Td (${esc(value)}) Tj ET`)
  const right = (rightX: number, y: number, size: number, font: string, value: string, color?: string) =>
    text(Math.max(48, rightX - value.length * size * 0.52), y, size, font, value, color)
  const rule = (y: number) => lines.push(`0.90 0.90 0.89 RG 0.7 w 48 ${y} m 547 ${y} l S`)

  // Header band
  lines.push('0.92 0.35 0.05 rg 0 732 595 110 re f')
  text(48, 806, 11, 'F2', 'ALGHAHIM AFRICA LTD  |  PROSPECT OS', '1 0.93 0.87')
  text(48, 776, 26, 'F2', title, '1 1 1')
  text(48, 752, 11, 'F1', `Generated ${new Date(report.generatedAt).toLocaleString('en-KE')}  |  Previous ${range} day${range === 1 ? '' : 's'}  |  Live workspace data`, '1 0.93 0.87')

  // KPI cards
  const kpis: [string, string][] = [
    ['Pipeline value', formatMoney(pipelineValue, currencyCode)],
    ['Saved prospects', String(report.metrics.savedProspects)],
    ['Tasks completed', String(report.metrics.tasksCompleted)],
    ['Completion rate', `${report.metrics.completionRate}%`],
    ['Overdue tasks', String(report.metrics.overdueTasks)],
    ['Outreach drafts', String(report.metrics.outreachDrafts)],
  ]
  let y = 700
  kpis.forEach(([name, value], i) => {
    const x = 48 + (i % 3) * 170
    const top = y - Math.floor(i / 3) * 78
    lines.push(`0.98 0.96 0.94 rg ${x} ${top - 58} 158 66 re f`)
    lines.push(`0.92 0.35 0.05 rg ${x} ${top + 4} 158 4 re f`)
    text(x + 12, top - 16, 9, 'F2', name.toUpperCase(), '0.47 0.45 0.43')
    text(x + 12, top - 42, value.length > 12 ? 15 : 20, 'F2', value)
  })
  y -= 176

  const section = (heading: string, rows: [string, string][]) => {
    if (y < 150) return
    text(48, y, 14, 'F2', heading); y -= 10; rule(y); y -= 22
    if (!rows.length) { text(48, y, 11, 'F1', 'No activity recorded in this window.', '0.47 0.45 0.43'); y -= 28; return }
    for (const [name, value] of rows.slice(0, 10)) {
      if (y < 90) break
      text(48, y, 11, 'F1', name)
      right(547, y, 11, 'F2', value)
      y -= 8; rule(y); y -= 16
    }
    y -= 14
  }

  section('Pipeline by stage (current)', Object.entries(byStage)
    .filter(([, s]) => s.count > 0)
    .map(([stage, s]) => [label(stage), `${s.count}  |  ${formatMoney(s.value, currencyCode)}`]))
  section('Activity by type', report.activityByType.map(([t, c]) => [label(t), String(c)]))
  section('Email events', Object.entries(report.emailCounts).sort((a, b) => b[1] - a[1]).map(([t, c]) => [label(t), String(c)]))

  text(48, 56, 9, 'F1', 'Prospect OS by Alghahim Africa Ltd  |  prospect.alghahim.co.ke  |  Figures from live workspace data.', '0.47 0.45 0.43')
  right(547, 56, 9, 'F1', 'Page 1 of 1', '0.47 0.45 0.43')

  const content = lines.join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object, i) => { offsets.push(pdf.length); pdf += `${i + 1} 0 obj\n${object}\nendobj\n` })
  const xref = pdf.length
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const o of offsets) pdf += `${String(o).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return new TextEncoder().encode(pdf)
}
