import { describe, expect, it } from 'vitest'
import { receiptEmailHtml, receiptFileName, receiptHtml, receiptPdf, receiptRows, type ReceiptData } from '@/lib/receipt'

const data: ReceiptData = {
  workspaceName: 'Alghahim Marketing',
  planName: 'Starter',
  amountKes: 1199,
  baseAmountKes: 1499,
  discountPercent: 20,
  foundingOffer: true,
  mpesaReceipt: 'ULBJ06814K',
  phoneMasked: '0716***763',
  reference: 'pos-ph-test',
  paidOn: '11 December 2026',
  paidUntil: '10 January 2027',
  providerLabel: 'M-Pesa via PayHero',
}

describe('receipt', () => {
  it('rows include founding offer, M-Pesa receipt and dates', () => {
    const rows = Object.fromEntries(receiptRows(data))
    expect(rows['Amount paid']).toBe('KES 1,199')
    expect(rows['Founding offer']).toContain('20%')
    expect(rows['M-Pesa receipt']).toBe('ULBJ06814K')
    expect(rows['Paid until']).toBe('10 January 2027')
  })

  it('marks admin test payments', () => {
    const rows = Object.fromEntries(receiptRows({ ...data, adminTest: true, amountKes: 1 }))
    expect(rows.Note).toBe('Admin test payment')
  })

  it('HTML receipt is branded, escaped and print-ready', () => {
    const html = receiptHtml({ ...data, workspaceName: '<script>x</script>' })
    expect(html).toContain('Alghahim Africa Ltd')
    expect(html).toContain('Ndhiwa Pri Road')
    expect(html).toContain('@page{size:A4')
    expect(html).not.toContain('<script>x</script>')
    expect(html).toContain('format=pdf')
  })

  it('email HTML is a beautiful professional invoice email', () => {
    const html = receiptEmailHtml(data)
    expect(html).toContain('Payment confirmed')
    expect(html).toContain('attached')
    expect(html).toContain('Previous invoices &amp; payment history')
    expect(html).toContain('KES 1,199')
    expect(html).toContain('ULBJ06814K')
    expect(html).toContain('Alghahim Marketing')
    expect(html).toContain('Ndhiwa Pri Road')
    expect(html).toContain('Open Prospect OS')
    expect(html).not.toContain('Payment history &amp; receipts')
  })

  it('PDF is a valid A4 document with receipt content', () => {
    const pdf = receiptPdf(data)
    const text = pdf.toString('utf8')
    expect(text.startsWith('%PDF-1.4')).toBe(true)
    expect(text).toContain('/MediaBox [0 0 595 842]')
    expect(text).toContain('ULBJ06814K')
    expect(text).toContain('KES 1,199')
    expect(text.trimEnd().endsWith('%%EOF')).toBe(true)
    expect(receiptFileName(data)).toBe('prospect-os-receipt-ULBJ06814K.pdf')
  })
})
