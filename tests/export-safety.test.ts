import { describe, expect, it } from 'vitest'
import { csvCell, escapeHtml, maskPhone, maskReceipt, neutralizeSpreadsheetFormula } from '@/lib/export-safety'
describe('export safety (H3/M5/M10)', () => {
  it('neutralises spreadsheet formulas incl. whitespace-prefixed', () => {
    for (const v of ['=2+2', '+cmd', '-2+2', '@SUM(A1)', '  =HYPERLINK("x")', '\t=cmd']) expect(neutralizeSpreadsheetFormula(v).startsWith("'")).toBe(true)
    expect(neutralizeSpreadsheetFormula('Acme Ltd')).toBe('Acme Ltd')
    expect(csvCell('=2+2')).toBe("'=2+2")
    expect(csvCell('a,b')).toBe('"a,b"')
  })
  it('escapes HTML and masks identifiers', () => {
    expect(escapeHtml('<script>alert(1)</script>')).not.toContain('<script>')
    expect(maskPhone('+254712345678')).toBe('+25***78')
    expect(maskReceipt('QABC123456')).toBe('***3456')
  })
})
