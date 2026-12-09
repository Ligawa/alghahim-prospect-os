export type HunterDecisionMaker = {
  email: string
  contactName: string | null
  jobTitle: string | null
  seniority: string | null
  department: string | null
  confidence: number | null
  verificationStatus: string | null
  sourceUrl: string | null
}

export type ExistingContact = {
  contactName: string | null
  jobTitle: string | null
  email: string | null
  phone: string | null
  emailVerified: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function text(value: unknown, limit = 160) {
  return typeof value === 'string' && value.trim() ? value.trim().slice(0, limit) : null
}

function safeSourceUrl(value: unknown) {
  const uri = text(value, 2048)
  if (!uri) return null
  try {
    const url = new URL(uri)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : null
  } catch {
    return null
  }
}

export function normalizeCompanyDomain(website: string) {
  const value = website.trim()
  if (!value || value.length > 2048) return null

  try {
    const url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null
    const hostname = url.hostname.toLowerCase().replace(/^www\./, '').replace(/\.$/, '')
    return /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(hostname) ? hostname : null
  } catch {
    return null
  }
}

export function parseHunterDecisionMakers(payload: unknown) {
  const root = isRecord(payload) ? payload : null
  const data = root && isRecord(root.data) ? root.data : null
  const rawEmails = data && Array.isArray(data.emails) ? data.emails : []
  const candidates: HunterDecisionMaker[] = []

  for (const raw of rawEmails) {
    if (!isRecord(raw) || raw.decision_maker !== true || typeof raw.value !== 'string') continue
    const email = raw.value.trim().toLowerCase()
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) continue
    const firstName = text(raw.first_name, 80)
    const lastName = text(raw.last_name, 80)
    const verification = isRecord(raw.verification) ? text(raw.verification.status, 40) : null
    const sources = Array.isArray(raw.sources) ? raw.sources : []
    const source = sources.find((item) => isRecord(item) && safeSourceUrl(item.uri))
    const confidence = typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.min(100, Math.max(0, raw.confidence))
      : null

    candidates.push({
      email,
      contactName: [firstName, lastName].filter(Boolean).join(' ') || null,
      jobTitle: text(raw.position, 120),
      seniority: text(raw.seniority, 40),
      department: text(raw.department, 60),
      confidence,
      verificationStatus: verification,
      sourceUrl: isRecord(source) ? safeSourceUrl(source.uri) : null,
    })
  }

  return {
    domain: data ? text(data.domain, 253) : null,
    organization: data ? text(data.organization, 160) : null,
    candidates: candidates.slice(0, 10),
  }
}
