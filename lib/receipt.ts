/**
 * Beautiful Prospect OS payment receipt: print-ready A4 HTML + a real
 * dependency-free PDF (generated server-side) for email attachment and
 * Billing-history download. Wilson, 11 Dec 2026.
 */

export type ReceiptData = {
  workspaceName: string
  planName: string
  seats?: number | null
  amountKes: number
  baseAmountKes?: number | null
  discountPercent?: number | null
  foundingOffer?: boolean | null
  adminTest?: boolean
  mpesaReceipt?: string | null
  phoneMasked?: string | null
  reference: string
  paidOn: string
  paidUntil: string
  providerLabel: string
}

export const RECEIPT_COMPANY = {
  name: 'Alghahim Africa Ltd',
  product: 'Prospect OS',
  addressLines: ['Ndhiwa Pri Road, Alghahim Building', 'P.O. Box 40302, Ndhiwa, Homa Bay County, Kenya'],
  email: 'info@alghahim.co.ke',
  phone: '+254 716 319 763',
  site: 'prospect.alghahim.co.ke',
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] as string)
}

export function receiptRows(data: ReceiptData): [string, string][] {
  return [
    ['Workspace', data.workspaceName],
    ['Plan', `${data.planName} (per seat)`],
    ...(data.seats ? [['Seats', String(data.seats)] as [string, string]] : []),
    ...(data.baseAmountKes && data.discountPercent
      ? [['List price', `KES ${data.baseAmountKes.toLocaleString('en-KE')}`] as [string, string],
         ['Founding offer', `${data.discountPercent}% off applied`] as [string, string]]
      : []),
    ['Amount paid', `KES ${data.amountKes.toLocaleString('en-KE')}`],
    ['Payment method', data.providerLabel],
    ...(data.mpesaReceipt ? [['M-Pesa receipt', data.mpesaReceipt] as [string, string]] : []),
    ...(data.phoneMasked ? [['Paid from', data.phoneMasked] as [string, string]] : []),
    ['Reference', data.reference],
    ['Paid on', data.paidOn],
    ['Paid until', data.paidUntil],
    ...(data.adminTest ? [['Note', 'Admin test payment'] as [string, string]] : []),
  ]
}

export function receiptFileName(data: ReceiptData) {
  const safe = (data.mpesaReceipt || data.reference).replace(/[^A-Za-z0-9_-]/g, '')
  return `prospect-os-receipt-${safe}.pdf`
}

const ORANGE = '#ea580c'
const DARK = '#1c1917'

export function receiptHtml(data: ReceiptData) {
  const rows = receiptRows(data)
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prospect OS receipt — ${escapeHtml(data.mpesaReceipt || data.reference)}</title>
<style>
@page{size:A4;margin:0}*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#f5f5f4;color:${DARK}}
.sheet{max-width:760px;margin:32px auto;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 10px 40px rgba(0,0,0,.08)}
.head{background:linear-gradient(135deg,${ORANGE},#c2410c);color:#fff;padding:36px 44px}
.head .brand{font-size:13px;letter-spacing:.22em;text-transform:uppercase;opacity:.9}
.head h1{margin:8px 0 4px;font-size:30px}.head p{margin:0;opacity:.92}
.amount{padding:28px 44px 4px;display:flex;justify-content:space-between;align-items:flex-end;gap:16px;flex-wrap:wrap}
.amount .big{font-size:40px;font-weight:800;color:${ORANGE};line-height:1}
.amount .label{font-size:12px;letter-spacing:.18em;text-transform:uppercase;color:#78716c}
.badge{display:inline-block;background:#fff7ed;color:#c2410c;border:1px solid #fed7aa;border-radius:999px;padding:5px 12px;font-size:12px;font-weight:600}
table{width:calc(100% - 88px);margin:20px 44px;border-collapse:collapse}
td{padding:11px 0;border-bottom:1px solid #e7e5e4;font-size:15px;vertical-align:top}
td:first-child{color:#78716c;width:38%}td:last-child{font-weight:600;text-align:right;word-break:break-all}
.foot{padding:8px 44px 36px;color:#57534e;font-size:14px;line-height:1.65}
.foot .thanks{font-size:16px;color:${DARK};font-weight:600}
.actions{max-width:760px;margin:0 auto 40px;text-align:center}
button,a.btn{background:${ORANGE};color:#fff;border:0;border-radius:10px;padding:12px 22px;font-size:15px;font-weight:600;cursor:pointer;text-decoration:none;display:inline-block;margin:0 6px}
@media print{body{background:#fff}.sheet{box-shadow:none;margin:0;max-width:none;border-radius:0}.actions{display:none}}
</style></head><body>
<div class="sheet">
  <div class="head"><div class="brand">${RECEIPT_COMPANY.name}</div><h1>Payment receipt</h1><p>Prospect OS subscription — thank you for your payment.</p></div>
  <div class="amount"><div><div class="label">Amount paid</div><div class="big">KES ${data.amountKes.toLocaleString('en-KE')}</div></div>
  <span class="badge">${data.adminTest ? 'Admin test · ' : ''}${escapeHtml(data.planName)} plan · paid until ${escapeHtml(data.paidUntil)}</span></div>
  <table>${rows.map(([label, value]) => `<tr><td>${escapeHtml(label)}</td><td>${escapeHtml(value)}</td></tr>`).join('')}</table>
  <div class="foot"><p class="thanks">Thank you for choosing Prospect OS.</p>
  <p>${RECEIPT_COMPANY.name}<br>${RECEIPT_COMPANY.addressLines.join('<br>')}<br>${RECEIPT_COMPANY.email} · ${RECEIPT_COMPANY.phone} · ${RECEIPT_COMPANY.site}</p>
  <p>Keep this receipt for your records. It is also available any time under Settings &gt; Billing &gt; Previous invoices &amp; payment history.</p></div>
</div>
<div class="actions"><button onclick="window.print()">Print / save as PDF</button><a class="btn" href="?reference=${encodeURIComponent(data.reference)}&amp;format=pdf">Download PDF</a></div>
</body></html>`
}

export function receiptEmailHtml(data: ReceiptData) {
  const rows = receiptRows(data)
  const glance: [string, string][] = [
    ['Plan', `${data.planName} (per seat)`],
    ['Amount paid', `KES ${data.amountKes.toLocaleString('en-KE')}`],
    ...(data.mpesaReceipt ? [['M-Pesa receipt', data.mpesaReceipt] as [string, string]] : []),
    ['Paid on', data.paidOn],
    ['Paid until', data.paidUntil],
    ['Workspace', data.workspaceName],
  ]
  const cell = 'padding:12px 16px;font-size:14px;line-height:1.5'
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>Prospect OS payment receipt</title></head>
<body style="margin:0;padding:0;background:#f5f5f4;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:${DARK}">
<div style="display:none;max-height:0;overflow:hidden">Payment confirmed — KES ${data.amountKes.toLocaleString('en-KE')} for Prospect OS ${escapeHtml(data.planName)}. Your receipt PDF is attached.</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f5f5f4;padding:32px 16px"><tr><td align="center">
<table role="presentation" width="640" cellpadding="0" cellspacing="0" style="width:100%;max-width:640px;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 10px 40px rgba(28,25,23,.08)">
  <tr><td style="background:${ORANGE};background:linear-gradient(135deg,${ORANGE},#c2410c);color:#ffffff;padding:36px 40px">
    <div style="font-size:12px;letter-spacing:.22em;text-transform:uppercase;opacity:.92">${RECEIPT_COMPANY.name}</div>
    <h1 style="margin:10px 0 6px;font-size:28px;line-height:1.2;font-weight:800">Payment confirmed</h1>
    <p style="margin:0;font-size:15px;line-height:1.6;opacity:.94">Thank you for your payment. Your Prospect OS ${escapeHtml(data.planName)} plan is active${data.adminTest ? ' (admin test)' : ''}.</p>
  </td></tr>
  <tr><td style="padding:32px 40px 8px">
    <p style="margin:0;font-size:15px;line-height:1.7">Hello,</p>
    <p style="margin:12px 0 0;font-size:15px;line-height:1.7">We have received your payment for <strong>${escapeHtml(data.workspaceName)}</strong>. Your invoice/receipt PDF is attached to this email, and the key details are below.</p>
  </td></tr>
  <tr><td style="padding:20px 40px 4px">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fff7ed;border:1px solid #fed7aa;border-radius:14px">
      <tr><td style="padding:20px 22px 6px;font-size:11px;letter-spacing:.18em;text-transform:uppercase;color:#9a3412">Amount paid</td></tr>
      <tr><td style="padding:0 22px 18px;font-size:36px;line-height:1.1;font-weight:800;color:${ORANGE}">KES ${data.amountKes.toLocaleString('en-KE')}</td></tr>
      ${glance.map(([label, value]) => `<tr><td style="padding:0 22px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #ffedd5"><tr><td style="${cell};padding-left:0;color:#78716c;width:42%">${escapeHtml(label)}</td><td style="${cell};padding-right:0;font-weight:700;text-align:right;word-break:break-all">${escapeHtml(value)}</td></tr></table></td></tr>`).join('')}
      <tr><td style="padding:8px 22px 14px"></td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:24px 40px 4px">
    <h2 style="margin:0 0 6px;font-size:16px">Full payment details</h2>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      ${rows.map(([label, value]) => `<tr><td style="${cell};padding-left:0;border-bottom:1px solid #e7e5e4;color:#78716c;width:42%">${escapeHtml(label)}</td><td style="${cell};padding-right:0;border-bottom:1px solid #e7e5e4;font-weight:600;text-align:right;word-break:break-all">${escapeHtml(value)}</td></tr>`).join('')}
    </table>
  </td></tr>
  <tr><td align="center" style="padding:28px 40px 8px">
    <a href="https://${RECEIPT_COMPANY.site}/" style="display:inline-block;background:${ORANGE};color:#ffffff;text-decoration:none;font-size:15px;font-weight:700;padding:14px 28px;border-radius:12px">Open Prospect OS</a>
    <p style="margin:16px 0 0;font-size:13px;line-height:1.65;color:#57534e">Download this receipt any time under <strong>Settings &gt; Billing &gt; Previous invoices &amp; payment history</strong>.</p>
  </td></tr>
  <tr><td style="padding:20px 40px 36px;border-top:1px solid #e7e5e4">
    <p style="margin:0;font-size:15px;line-height:1.7"><strong>Thank you for choosing Prospect OS.</strong></p>
    <p style="margin:12px 0 0;font-size:13px;line-height:1.7;color:#57534e">${RECEIPT_COMPANY.name}<br>${RECEIPT_COMPANY.addressLines.join('<br>')}<br><a href="mailto:${RECEIPT_COMPANY.email}" style="color:${ORANGE};text-decoration:none">${RECEIPT_COMPANY.email}</a> · ${RECEIPT_COMPANY.phone} · ${RECEIPT_COMPANY.site}</p>
    <p style="margin:16px 0 0;font-size:12px;line-height:1.6;color:#a8a29e">You received this email because a payment was made for your Prospect OS workspace. Keep it with the attached PDF for your records.</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`
}

export function receiptEmailText(data: ReceiptData) {
  return `Thank you for your payment. Your Prospect OS payment is confirmed.\n\n${receiptRows(data).map(([label, value]) => `${label}: ${value}`).join('\n')}\n\nYour receipt PDF is attached, and is also available under Settings > Billing > Previous invoices & payment history.\n\n${RECEIPT_COMPANY.name}\n${RECEIPT_COMPANY.addressLines.join('\n')}\n${RECEIPT_COMPANY.email} · ${RECEIPT_COMPANY.phone}`
}

/* ---- Minimal dependency-free PDF (A4, Helvetica) ---- */

function pdfEscape(value: string) {
  return value.replace(/[^\x20-\x7E]/g, '-').replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)')
}

export function receiptPdf(data: ReceiptData): Buffer {
  const rows = receiptRows(data)
  const lines: string[] = []
  const text = (x: number, y: number, size: number, font: string, value: string, color = '0.11 0.10 0.09') =>
    lines.push(`${color} rg BT /${font} ${size} Tf ${x} ${y} Td (${pdfEscape(value)}) Tj ET`)
  const rightText = (rightX: number, y: number, size: number, font: string, value: string) => {
    const width = value.length * size * 0.52
    text(Math.max(56, rightX - width), y, size, font, value)
  }

  // Header band (orange) — A4 is 595 x 842 pt.
  lines.push('0.92 0.35 0.05 rg 0 722 595 120 re f')
  text(56, 800, 11, 'F2', 'ALGHAHIM AFRICA LTD', '1 0.93 0.87')
  text(56, 768, 28, 'F2', 'Payment receipt', '1 1 1')
  text(56, 744, 12, 'F1', 'Prospect OS subscription - thank you for your payment.', '1 0.93 0.87')

  text(56, 688, 10, 'F2', 'AMOUNT PAID', '0.47 0.45 0.43')
  text(56, 652, 34, 'F2', `KES ${data.amountKes.toLocaleString('en-KE')}`, '0.92 0.35 0.05')
  rightText(539, 660, 12, 'F2', `${data.adminTest ? 'Admin test - ' : ''}${data.planName} plan`)
  rightText(539, 642, 11, 'F1', `Paid until ${data.paidUntil}`)

  let y = 606
  for (const [label, value] of rows) {
    text(56, y, 11, 'F1', label, '0.47 0.45 0.43')
    rightText(539, y, 11, 'F2', value.length > 52 ? `${value.slice(0, 49)}...` : value)
    lines.push(`0.90 0.90 0.89 RG 0.7 w 56 ${y - 9} m 539 ${y - 9} l S`)
    y -= 27
  }

  y -= 16
  text(56, y, 13, 'F2', 'Thank you for choosing Prospect OS.'); y -= 24
  for (const line of [RECEIPT_COMPANY.name, ...RECEIPT_COMPANY.addressLines, `${RECEIPT_COMPANY.email}  |  ${RECEIPT_COMPANY.phone}  |  ${RECEIPT_COMPANY.site}`]) {
    text(56, y, 11, 'F1', line, '0.34 0.33 0.31'); y -= 17
  }
  y -= 8
  text(56, y, 10, 'F1', 'Keep this receipt for your records. It is also available under Settings > Billing >', '0.47 0.45 0.43'); y -= 15
  text(56, y, 10, 'F1', 'Previous invoices & payment history in Prospect OS.', '0.47 0.45 0.43')

  const content = lines.join('\n')
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content)} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
  ]
  let pdf = '%PDF-1.4\n'
  const offsets: number[] = []
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(pdf))
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`
  })
  const xref = Buffer.byteLength(pdf)
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const offset of offsets) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(pdf, 'utf8')
}
