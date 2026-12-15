// Pen-test H3/M5: values leaving the app in CSV/Excel/HTML must never be
// interpreted as a spreadsheet formula or as markup by the recipient.
export function neutralizeSpreadsheetFormula(text: string): string {
  // Leading whitespace/control chars are stripped by some spreadsheet apps
  // before evaluating, so test after trimming them.
  return /^[\s\u0000-\u001f]*[=+\-@|%]/.test(text) ? `'${text}` : text
}
export function csvCell(value: unknown): string {
  const text = neutralizeSpreadsheetFormula(String(value ?? ''))
  return /[",\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}
export function maskPhone(value: unknown): string {
  const text = String(value ?? '')
  return text.length > 5 ? `${text.slice(0, 3)}***${text.slice(-2)}` : text ? '***' : ''
}
export function maskReceipt(value: unknown): string {
  const text = String(value ?? '')
  return text.length > 4 ? `***${text.slice(-4)}` : text ? '***' : ''
}
