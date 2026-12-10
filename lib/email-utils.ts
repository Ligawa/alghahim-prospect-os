/**
 * Placeholder / template email addresses that must never be presented to users
 * as verified contacts. These show up in scraped website content and in
 * imported directory rows (e.g. `name@example.com`, `your.email@example.com`,
 * `%20…` artefacts, Wix sentry addresses).
 */

const PLACEHOLDER_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'example.edu',
  'test.com',
  'invalid',
  'localhost',
])

const PLACEHOLDER_LOCALS = new Set(['your.email', 'your_email', 'your-email', 'name', 'email', 'firstname.lastname'])

/** True when the address is a template/placeholder rather than a real contact. */
export function isPlaceholderEmail(email: string): boolean {
  const value = email.trim().toLowerCase()
  if (!value || !value.includes('@') || value.includes(' ') || value.includes('%20')) return true
  const atIndex = value.lastIndexOf('@')
  const local = value.slice(0, atIndex)
  const domain = value.slice(atIndex + 1)
  if (!local || !domain) return true
  if (PLACEHOLDER_DOMAINS.has(domain)) return true
  if (domain.endsWith('.wixpress.com')) return true
  if (domain.endsWith('.example')) return true
  if (PLACEHOLDER_LOCALS.has(local)) return true
  return false
}

/** Split an address list into real addresses and placeholders. */
export function partitionEmails(emails: string[]): { real: string[]; placeholders: string[] } {
  const real: string[] = []
  const placeholders: string[] = []
  for (const email of emails) {
    if (isPlaceholderEmail(email)) placeholders.push(email)
    else real.push(email)
  }
  return { real, placeholders }
}
