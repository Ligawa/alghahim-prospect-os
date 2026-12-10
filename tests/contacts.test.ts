import { describe, expect, it } from 'vitest'
import { buildBusinessContacts, primaryContactName } from '@/lib/contacts'

describe('buildBusinessContacts', () => {
  it('assembles a multi-contact list from internal sources only', () => {
    const { contacts, primary, hasNamedContact } = buildBusinessContacts({
      datasetContactPerson: 'Amina Odhiambo',
      datasetEmail: 'info@kisumuschool.ac.ke',
      datasetPhone: '+254 722 111 222',
      datasetSourceUrl: 'https://directory.example.ke/kisumu-school',
      placesEmails: ['admissions@kisumuschool.ac.ke'],
      placesContactLinks: ['https://facebook.com/kisumuschool'],
      businessPhone: '+254 722 111 222',
    })

    expect(hasNamedContact).toBe(true)
    expect(primary?.kind).toBe('person')
    expect(primary?.name).toBe('Amina Odhiambo')
    expect(primary?.source).toBe('dataset')

    const person = contacts.find((point) => point.kind === 'person')
    expect(person?.email).toBe('info@kisumuschool.ac.ke')
    expect(person?.verification).toBe('as-published')
    expect(person?.sourceUrl).toBe('https://directory.example.ke/kisumu-school')

    const emails = contacts.filter((point) => point.kind === 'business-email')
    expect(emails.map((point) => point.email)).toEqual(['admissions@kisumuschool.ac.ke'])
    expect(emails[0]?.source).toBe('google-places')

    const phone = contacts.find((point) => point.kind === 'business-phone')
    expect(phone?.phone).toBe('+254 722 111 222')
    expect(phone?.source).toBe('dataset')

    const link = contacts.find((point) => point.kind === 'link')
    expect(link?.url).toBe('https://facebook.com/kisumuschool')

    // No contact is ever labelled verified — only the two honest labels exist.
    expect(contacts.every((point) => ['as-published', 'needs-verification'].includes(point.verification))).toBe(true)
  })

  it('rejects placeholder emails instead of showing them as contacts', () => {
    const { contacts, primary, hasNamedContact } = buildBusinessContacts({
      datasetContactPerson: 'Brian Otieno',
      datasetEmail: 'name@example.com',
      placesEmails: ['your.email@example.com', 'hello@realbusiness.co.ke'],
      businessPhone: '020 123 4567',
    })

    const shownEmails = contacts.flatMap((point) => (point.email ? [point.email] : []))
    expect(shownEmails).toEqual(['hello@realbusiness.co.ke'])
    expect(shownEmails).not.toContain('name@example.com')
    expect(shownEmails).not.toContain('your.email@example.com')
    // The named person is still shown, just without the placeholder email.
    expect(hasNamedContact).toBe(true)
    expect(primary?.name).toBe('Brian Otieno')
    expect(primary?.email ?? null).toBe(null)
  })

  it('reports no named contact when none is on file', () => {
    const { contacts, primary, hasNamedContact } = buildBusinessContacts({
      placesEmails: ['info@nakuruhotel.co.ke'],
      businessPhone: '+254 700 000 000',
    })

    expect(hasNamedContact).toBe(false)
    expect(primaryContactName({ placesEmails: ['info@nakuruhotel.co.ke'], businessPhone: '+254 700 000 000' })).toBe(null)
    // The first Places contact point is still the primary display point.
    expect(primary?.kind).toBe('business-email')
    expect(primary?.email).toBe('info@nakuruhotel.co.ke')
    expect(contacts.map((point) => point.kind)).toEqual(['business-email', 'business-phone'])
  })

  it('returns an empty list when the business holds no contact point at all', () => {
    const { contacts, primary, hasNamedContact } = buildBusinessContacts({})
    expect(contacts).toEqual([])
    expect(primary).toBe(null)
    expect(hasNamedContact).toBe(false)
  })

  it('attributes each contact point to its source', () => {
    const { contacts } = buildBusinessContacts({
      datasetContactPerson: 'Wanjiru Kamau',
      datasetEmail: 'wanjiru@clinic.co.ke',
      datasetSourceUrl: 'https://directory.example.ke/clinic',
      storedContact: { contactName: 'Wanjiru Kamau', jobTitle: 'Director', email: 'wanjiru@clinic.co.ke', source: 'manual' },
      placesEmails: ['reception@clinic.co.ke'],
    })

    const person = contacts.filter((point) => point.kind === 'person')
    expect(person).toHaveLength(2)
    expect(person[0]?.source).toBe('dataset')
    expect(person[0]?.sourceUrl).toBe('https://directory.example.ke/clinic')
    expect(person[1]?.source).toBe('manual')
    expect(person[1]?.jobTitle).toBe('Director')
    expect(person[1]?.verification).toBe('needs-verification')
    const placesEmail = contacts.find((point) => point.email === 'reception@clinic.co.ke')
    expect(placesEmail?.source).toBe('google-places')
  })

  it('merges a stored contact written from the dataset instead of listing the person twice', () => {
    const { contacts, primary } = buildBusinessContacts({
      datasetContactPerson: 'Amina Odhiambo',
      datasetEmail: 'info@kisumuschool.ac.ke',
      datasetPhone: '+254 722 111 222',
      storedContact: { contactName: 'Amina Odhiambo', email: 'info@kisumuschool.ac.ke', phone: '+254 722 111 222', source: 'dataset' },
    })

    const people = contacts.filter((point) => point.kind === 'person')
    expect(people).toHaveLength(1)
    expect(people[0]?.source).toBe('dataset')
    expect(people[0]?.verification).toBe('as-published')
    expect(primary?.name).toBe('Amina Odhiambo')
  })

  it('selects the primary contact: dataset person, then stored manual, then first Places contact', () => {
    expect(primaryContactName({
      datasetContactPerson: 'Amina Odhiambo',
      storedContact: { contactName: 'Brian Otieno', source: 'manual' },
    })).toBe('Amina Odhiambo')

    expect(primaryContactName({
      storedContact: { contactName: 'Brian Otieno', source: 'manual' },
      placesEmails: ['info@business.co.ke'],
    })).toBe('Brian Otieno')

    expect(primaryContactName({ placesEmails: ['info@business.co.ke'] })).toBe(null)
  })

  it('does not duplicate an email already carried on a person point', () => {
    const { contacts } = buildBusinessContacts({
      datasetContactPerson: 'Amina Odhiambo',
      datasetEmail: 'info@kisumuschool.ac.ke',
      placesEmails: ['INFO@kisumuschool.ac.ke', 'office@kisumuschool.ac.ke'],
    })

    const emails = contacts.flatMap((point) => (point.email ? [point.email] : []))
    expect(emails).toEqual(['info@kisumuschool.ac.ke', 'office@kisumuschool.ac.ke'])
  })

  it('ignores invalid contact links', () => {
    const { contacts } = buildBusinessContacts({
      placesContactLinks: ['not a url', 'ftp://files.example.com', 'https://instagram.com/realbusiness'],
    })
    const links = contacts.filter((point) => point.kind === 'link')
    expect(links.map((point) => point.url)).toEqual(['https://instagram.com/realbusiness'])
  })
})
