/**
 * Named contacts built from Alghahim's own internal sources only:
 * the East Africa dataset row (contact_person + business email/phone) and
 * contact details already held from Google Places (emails / contact_links
 * on the saved prospect). No third-party enrichment is used, and no contact
 * is ever shown as "verified" on Alghahim's authority.
 *
 * `contact_enrichment` holds ONE row per lead, so this is a display list:
 * one primary named contact per business plus the business contact points
 * (emails / links). Multi-row contact storage does not exist in Phase 1.
 */
import { isPlaceholderEmail } from '@/lib/email-utils'

export type ContactPointKind = 'person' | 'business-email' | 'business-phone' | 'link'
export type ContactSource = 'dataset' | 'google-places' | 'manual'
/** Never 'verified': published listings are 'as-published', anything else needs checking. */
export type VerificationLabel = 'as-published' | 'needs-verification'

export type BusinessContact = {
  kind: ContactPointKind
  name?: string | null
  jobTitle?: string | null
  email?: string | null
  phone?: string | null
  url?: string | null
  source: ContactSource
  sourceUrl?: string | null
  verification: VerificationLabel
}

export type StoredContactInput = {
  contactName?: string | null
  jobTitle?: string | null
  email?: string | null
  phone?: string | null
  source?: string | null
}

export type BusinessContactInput = {
  datasetContactPerson?: string | null
  datasetEmail?: string | null
  datasetPhone?: string | null
  datasetSourceUrl?: string | null
  storedContact?: StoredContactInput | null
  /** Emails already held on the saved prospect / lead (Places scrape). */
  placesEmails?: (string | null)[] | null
  /** Contact links already held on the saved prospect / lead. */
  placesContactLinks?: (string | null)[] | null
  /** Fallback business phone from the saved prospect / lead record. */
  businessPhone?: string | null
}

export type BusinessContactList = {
  contacts: BusinessContact[]
  /** One primary contact point per business, for display on cards. */
  primary: BusinessContact | null
  hasNamedContact: boolean
}

function cleanText(value: string | null | undefined): string {
  return typeof value === 'string' ? value.trim() : ''
}

function cleanEmail(value: string | null | undefined): string {
  const email = cleanText(value).toLowerCase()
  // Placeholder / template addresses are never stored or shown as contacts.
  return email && !isPlaceholderEmail(email) ? email : ''
}

function sameName(a: string, b: string): boolean {
  return a.length > 0 && a.toLowerCase() === b.toLowerCase()
}

/**
 * Build the contact list for a business from internal sources only.
 * Primary contact = dataset contact_person where present, else the stored
 * manual contact, else the first Places contact point. A stored contact
 * written from the dataset (source 'dataset', same name) is the same person
 * as the dataset row, so it is merged rather than listed twice.
 */
export function buildBusinessContacts(input: BusinessContactInput): BusinessContactList {
  const datasetName = cleanText(input.datasetContactPerson)
  const datasetEmail = cleanEmail(input.datasetEmail)
  const datasetPhone = cleanText(input.datasetPhone)
  const datasetSourceUrl = cleanText(input.datasetSourceUrl) || null
  const stored = input.storedContact ?? null
  const storedName = cleanText(stored?.contactName)
  const storedEmail = cleanEmail(stored?.email)
  const storedPhone = cleanText(stored?.phone)
  const storedTitle = cleanText(stored?.jobTitle)
  const storedSource = cleanText(stored?.source).toLowerCase()
  const hasStoredContact = Boolean(storedName || storedEmail || storedPhone || storedTitle)
  const storedIsDatasetPerson = storedSource === 'dataset' && sameName(storedName, datasetName)

  const contacts: BusinessContact[] = []
  const emailsOnPersonPoints = new Set<string>()

  if (datasetName) {
    if (storedIsDatasetPerson) {
      // The save flow already copied this dataset person into
      // contact_enrichment; show the single merged person, not two rows.
      contacts.push({
        kind: 'person',
        name: storedName,
        jobTitle: storedTitle || null,
        email: storedEmail || datasetEmail || null,
        source: 'dataset',
        sourceUrl: datasetSourceUrl,
        verification: 'as-published',
      })
    } else {
      contacts.push({
        kind: 'person',
        name: datasetName,
        email: datasetEmail || null,
        source: 'dataset',
        sourceUrl: datasetSourceUrl,
        verification: 'as-published',
      })
    }
    if (datasetEmail) emailsOnPersonPoints.add(datasetEmail)
    if (storedIsDatasetPerson && storedEmail) emailsOnPersonPoints.add(storedEmail)
  }

  if (hasStoredContact && !storedIsDatasetPerson) {
    contacts.push({
      kind: 'person',
      name: storedName || null,
      jobTitle: storedTitle || null,
      email: storedEmail || null,
      // A phone stored from the dataset is the business phone, not the
      // person's direct line; it is shown as a business-phone point below.
      phone: storedSource === 'dataset' ? null : storedPhone || null,
      source: storedSource === 'dataset' ? 'dataset' : 'manual',
      verification: storedSource === 'dataset' ? 'as-published' : 'needs-verification',
    })
    if (storedEmail) emailsOnPersonPoints.add(storedEmail)
  }

  // Business emails not already carried on a person point.
  const seenEmails = new Set<string>(emailsOnPersonPoints)
  const extraEmails: { email: string; source: ContactSource; sourceUrl: string | null }[] = []
  if (datasetEmail && !seenEmails.has(datasetEmail)) {
    extraEmails.push({ email: datasetEmail, source: 'dataset', sourceUrl: datasetSourceUrl })
    seenEmails.add(datasetEmail)
  }
  for (const raw of input.placesEmails ?? []) {
    const email = cleanEmail(raw)
    if (email && !seenEmails.has(email)) {
      extraEmails.push({ email, source: 'google-places', sourceUrl: null })
      seenEmails.add(email)
    }
  }
  for (const entry of extraEmails) {
    contacts.push({
      kind: 'business-email',
      email: entry.email,
      source: entry.source,
      sourceUrl: entry.sourceUrl,
      verification: 'as-published',
    })
  }

  // Business phone: the dataset phone first, else the record's phone. It is
  // never presented as the contact's direct line.
  const businessPhone = datasetPhone || cleanText(input.businessPhone) || (storedIsDatasetPerson ? storedPhone : '')
  if (businessPhone) {
    contacts.push({
      kind: 'business-phone',
      phone: businessPhone,
      source: datasetPhone ? 'dataset' : 'google-places',
      verification: 'as-published',
    })
  }

  for (const raw of input.placesContactLinks ?? []) {
    const url = cleanText(raw)
    if (!url) continue
    const candidate = /^[a-z][a-z\d+.-]*:\/\//i.test(url) ? url : `https://${url}`
    try {
      const parsed = new URL(candidate)
      if (!['http:', 'https:'].includes(parsed.protocol) || !parsed.hostname.includes('.')) continue
    } catch {
      continue
    }
    if (contacts.some((point) => point.kind === 'link' && point.url === url)) continue
    contacts.push({ kind: 'link', url, source: 'google-places', verification: 'as-published' })
  }

  const namedPerson = contacts.find((point) => point.kind === 'person' && cleanText(point.name))
  const firstPlacesPoint = contacts.find((point) => point.source === 'google-places')
  const primary = namedPerson ?? firstPlacesPoint ?? contacts[0] ?? null

  return { contacts, primary, hasNamedContact: Boolean(namedPerson) }
}

/** Primary named contact for a business, for display on cards. Null when none is on file. */
export function primaryContactName(input: BusinessContactInput): string | null {
  const { primary } = buildBusinessContacts(input)
  if (!primary || primary.kind !== 'person') return null
  return cleanText(primary.name) || null
}
