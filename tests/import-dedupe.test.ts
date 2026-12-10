import { describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  authorizeWorkspace: vi.fn(),
}))

vi.mock('@/lib/workspace-authorization', () => ({
  authorizeWorkspace: mocks.authorizeWorkspace,
}))

import {
  MAX_IMPORT_ROWS,
  classifyImportRows,
  cleanImportRow,
  confirmedImportRows,
  emptyExistingImportSets,
  normaliseImportRows,
  parseCsv,
  type ExistingImportSets,
  type NormalisedImportRow,
} from '@/lib/import-dedupe'
import { buildCsvPlaceId } from '@/app/api/crm/import/route'

const HEADER = 'Business name,Email,Phone,Social media,Country,Region,City,Locality,Business category,Area of expertise,Website,Contact person,Source URL'

function rowsFromCsv(csv: string): NormalisedImportRow[] {
  const { header, rows } = parseCsv(csv)
  return normaliseImportRows(header, rows)
}

function singleRow(csv: string): NormalisedImportRow {
  const rows = rowsFromCsv(csv)
  expect(rows).toHaveLength(1)
  return rows[0]
}

function classify(csv: string, existing: ExistingImportSets = emptyExistingImportSets()) {
  return classifyImportRows(rowsFromCsv(csv), existing, buildCsvPlaceId)
}

describe('parseCsv', () => {
  it('handles quoted fields with embedded commas', () => {
    const { header, rows } = parseCsv(`${HEADER}\n"Acme, Ltd",info@acme.co.ke,0712345678,,,,Nairobi,,Schools,,https://acme.co.ke,,`)
    expect(header[0]).toBe('Business name')
    expect(rows).toHaveLength(1)
    expect(rows[0][0]).toBe('Acme, Ltd')
    expect(rows[0][1]).toBe('info@acme.co.ke')
  })

  it('handles embedded newlines inside quoted fields', () => {
    const { rows } = parseCsv('Company,Email\n"Acme\nLimited",info@acme.co.ke\nBeta,beta@example.org')
    expect(rows).toHaveLength(2)
    expect(rows[0][0]).toBe('Acme\nLimited')
    expect(rows[1][0]).toBe('Beta')
  })

  it('handles CRLF line endings', () => {
    const { header, rows } = parseCsv('Company,Email\r\nAcme,info@acme.co.ke\r\nBeta,beta@example.org\r\n')
    expect(header).toEqual(['Company', 'Email'])
    expect(rows).toHaveLength(2)
    expect(rows[1][0]).toBe('Beta')
  })

  it('handles escaped double quotes and drops fully-empty lines', () => {
    const { rows } = parseCsv('Company,Email\n"Say ""Hi"" Ltd",info@sayhi.co.ke\n\n,,\nBeta,beta@example.org')
    expect(rows).toHaveLength(2)
    expect(rows[0][0]).toBe('Say "Hi" Ltd')
  })

  it('strips a BOM and trims header cells', () => {
    const { header } = parseCsv('\uFEFF Company , Email \nAcme,info@acme.co.ke')
    expect(header).toEqual(['Company', 'Email'])
  })
})

describe('normaliseImportRows', () => {
  it('maps the dataset column names case-insensitively', () => {
    const row = singleRow(`${HEADER}\nAcme Builders,info@acme.co.ke,+254712345678,https://facebook.com/acme,Kenya,Nairobi County,Nairobi,Kilimani,Schools,Private schools,acme.co.ke,Jane Mwangi,https://source.example/acme`)
    expect(row.company).toBe('Acme Builders')
    expect(row.email).toBe('info@acme.co.ke')
    expect(row.phone).toBe('+254712345678')
    expect(row.social).toBe('https://facebook.com/acme')
    expect(row.country).toBe('Kenya')
    expect(row.region).toBe('Nairobi County')
    expect(row.city).toBe('Nairobi')
    expect(row.locality).toBe('Kilimani')
    expect(row.category).toBe('Schools')
    expect(row.expertise).toBe('Private schools')
    expect(row.website).toBe('acme.co.ke')
    expect(row.contactPerson).toBe('Jane Mwangi')
    expect(row.sourceUrl).toBe('https://source.example/acme')
  })

  it('accepts "What they do" for expertise and a plain "company" header', () => {
    const row = singleRow('company,What they do,Email\nBeta Traders,Wholesale,beta@example.org')
    expect(row.company).toBe('Beta Traders')
    expect(row.expertise).toBe('Wholesale')
    expect(row.email).toBe('beta@example.org')
  })

  it('trims values, drops empty strings and lowercases the email', () => {
    const row = singleRow('Business name,Email,Phone,City\n  Acme  ,  INFO@Acme.Co.Ke  , , Nairobi ')
    expect(row.company).toBe('Acme')
    expect(row.email).toBe('info@acme.co.ke')
    expect(row.phone).toBe('')
    expect(row.city).toBe('Nairobi')
  })

  it('derives the phone, email and name+city keys', () => {
    const row = singleRow('Business name,Email,Phone,City\nAcme Ltd,info@acme.co.ke,+254712345678,Nairobi')
    expect(row.phoneKey).toBe('712345678')
    expect(row.emailKey).toBe('info@acme.co.ke')
    expect(row.nameCityKey).toBe('acme|nairobi')
  })
})

describe('cleanImportRow', () => {
  it('treats a placeholder email as no email', () => {
    const row = singleRow('Business name,Email,Phone\nAcme,name@example.com,0712345678')
    const { row: cleaned, error } = cleanImportRow(row)
    expect(error).toBeNull()
    expect(cleaned.email).toBe('')
  })

  it('rejects a malformed email', () => {
    const row = singleRow('Business name,Email,Phone\nAcme,not-an-email,0712345678')
    expect(cleanImportRow(row).error).toBe('Email address is not valid.')
  })

  it('rejects a company name over 200 characters', () => {
    const row = singleRow(`Business name,Email\n${'A'.repeat(201)},info@acme.co.ke`)
    expect(cleanImportRow(row).error).toMatch(/200 characters/)
  })

  it('rejects a phone number over 80 characters', () => {
    const row = singleRow(`Business name,Phone\nAcme,${'1'.repeat(81)}`)
    expect(cleanImportRow(row).error).toMatch(/80 characters/)
  })

  it('normalises a bare website to https and rejects a bad one', () => {
    const ok = singleRow('Business name,Website,Phone\nAcme,acme.co.ke,0712345678')
    const cleaned = cleanImportRow(ok)
    expect(cleaned.error).toBeNull()
    expect(cleaned.row.website).toBe('https://acme.co.ke/')
    const bad = singleRow('Business name,Website,Phone\nAcme,not a url,0712345678')
    expect(cleanImportRow(bad).error).toBe('Website is not a valid http(s) URL.')
  })
})

describe('classifyImportRows', () => {
  it('flags an exact duplicate on email, case-insensitively', () => {
    const existing = emptyExistingImportSets()
    existing.emails.add('saved@acme.co.ke')
    const preview = classify('Business name,Email,Phone\nAcme,SAVED@ACME.CO.KE,0799999999', existing)
    expect(preview.exactDuplicates).toBe(1)
    expect(preview.rows[0].status).toBe('exact-duplicate')
    expect(preview.rows[0].reason).toMatch(/email/)
  })

  it('flags an exact duplicate on phone across Kenyan formats', () => {
    const existing = emptyExistingImportSets()
    existing.phones.add('712345678')
    for (const phone of ['+254712345678', '254712345678', '0712345678', '0712 345 678']) {
      const preview = classify(`Business name,Phone\nAcme,${phone}`, existing)
      expect(preview.rows[0].status).toBe('exact-duplicate')
    }
  })

  it('flags an exact duplicate on dataset_key', () => {
    const existing = emptyExistingImportSets()
    existing.datasetKeys.add('abc123key')
    const preview = classify('Business name,Email,dataset_key\nAcme,new@acme.co.ke,abc123key', existing)
    expect(preview.rows[0].status).toBe('exact-duplicate')
    expect(preview.rows[0].reason).toMatch(/dataset key/)
  })

  it('flags a probable duplicate on same normalised name + same city', () => {
    const existing = emptyExistingImportSets()
    existing.nameCityKeys.add('acme builders|nairobi')
    const preview = classify('Business name,Email,Phone,City\nAcme Builders Ltd,other@acme.co.ke,0799999999,Nairobi', existing)
    expect(preview.rows[0].status).toBe('probable-duplicate')
    expect(preview.newCount).toBe(0)
  })

  it('does not flag a probable duplicate when the city differs', () => {
    const existing = emptyExistingImportSets()
    existing.nameCityKeys.add('acme builders|nairobi')
    const preview = classify('Business name,Email,Phone,City\nAcme Builders,other@acme.co.ke,0799999999,Mombasa', existing)
    expect(preview.rows[0].status).toBe('new')
  })

  it('skips rows with no contact point at all', () => {
    const preview = classify('Business name,City,Country\nAcme,Nairobi,Kenya')
    expect(preview.rows[0].status).toBe('skipped-no-contact')
    expect(preview.skippedNoContact).toBe(1)
    expect(preview.newCount).toBe(0)
  })

  it('skips rows with no company name', () => {
    const preview = classify('Business name,Email,Phone\n,info@acme.co.ke,0712345678')
    expect(preview.rows[0].status).toBe('skipped-no-name')
    expect(preview.skippedNoName).toBe(1)
  })

  it('treats a placeholder email as no email — and skips when it is the only contact point', () => {
    const preview = classify('Business name,Email\nAcme,name@example.com')
    expect(preview.rows[0].status).toBe('skipped-no-contact')
    expect(preview.rows[0].row.email).toBe('')
  })

  it('keeps a row whose placeholder email is backed by a phone, with the email dropped', () => {
    const preview = classify('Business name,Email,Phone\nAcme,your.email@example.com,0712345678')
    expect(preview.rows[0].status).toBe('new')
    expect(preview.rows[0].row.email).toBe('')
  })

  it('counts invalid rows as skipped, never fatal to the batch', () => {
    const preview = classify('Business name,Email,Phone\nAcme,not-an-email,0712345678\nBeta,beta@example.org,0722222222')
    expect(preview.skippedInvalid).toBe(1)
    expect(preview.newCount).toBe(1)
    expect(preview.rows[0].status).toBe('skipped-invalid')
    expect(preview.rows[1].status).toBe('new')
  })

  it('never auto-merges: an exact duplicate stays reported, not written', () => {
    const existing = emptyExistingImportSets()
    existing.emails.add('saved@acme.co.ke')
    const preview = classify('Business name,Email\nAcme,saved@acme.co.ke', existing)
    expect(confirmedImportRows(preview, [])).toHaveLength(0)
  })
})

describe('buildCsvPlaceId', () => {
  it('is stable and collapses phone formats to the same id', () => {
    const a = singleRow('Business name,Email,Phone,City\nAcme Ltd,info@acme.co.ke,+254712345678,Nairobi')
    const b = singleRow('Business name,Email,Phone,City\nAcme Ltd,info@acme.co.ke,0712345678,Nairobi')
    expect(buildCsvPlaceId(a)).toBe(buildCsvPlaceId(b))
    expect(buildCsvPlaceId(a)).toMatch(/^csv:[0-9a-f]{64}$/)
  })

  it('differs when the company, city or contact point differs', () => {
    const base = singleRow('Business name,Email,Phone,City\nAcme,info@acme.co.ke,0712345678,Nairobi')
    const otherCity = singleRow('Business name,Email,Phone,City\nAcme,info@acme.co.ke,0712345678,Mombasa')
    expect(buildCsvPlaceId(base)).not.toBe(buildCsvPlaceId(otherCity))
  })
})

describe('acceptance scenario (plan §3.5)', () => {
  const newRows = Array.from({ length: 10 }, (_, i) =>
    `New Business ${i + 1},new${i + 1}@example.org,07${String(10000000 + i)},Newtown${i + 1}`,
  )

  function existingSets(): ExistingImportSets {
    const existing = emptyExistingImportSets()
    existing.emails.add('saved@acme.co.ke')
    existing.phones.add('712345678')
    existing.datasetKeys.add('key-9')
    existing.nameCityKeys.add('acme builders|nairobi')
    existing.nameCityKeys.add('zebra logistics|mombasa')
    return existing
  }

  it('previews 10 new / 3 skipped / 2 to review', () => {
    const rows = rowsFromCsv([
      'Business name,Email,Phone,City,dataset_key',
      ...newRows.map((row) => `${row},`),
      'Saved By Email,saved@acme.co.ke,0799999991,Nairobi,',
      'Saved By Phone,other@phone.co.ke,+254712345678,Kisumu,',
      'Saved By Key,key@dataset.co.ke,0799999993,Nakuru,key-9',
      'Acme Builders Ltd,probable1@example.org,0799999994,Nairobi,',
      'Zebra Logistics,probable2@example.org,0799999995,Mombasa,',
    ].join('\n'))
    const preview = classifyImportRows(rows, existingSets(), buildCsvPlaceId)
    expect(preview.total).toBe(15)
    expect(preview.newCount).toBe(10)
    expect(preview.exactDuplicates).toBe(3)
    expect(preview.probableDuplicates).toBe(2)
    expect(preview.skippedNoContact).toBe(0)
    expect(preview.skippedNoName).toBe(0)
    expect(preview.skippedInvalid).toBe(0)
  })

  it('writes exactly the 10 new rows on confirm, and 12 when both probables are kept', () => {
    const rows = rowsFromCsv([
      'Business name,Email,Phone,City,dataset_key',
      ...newRows.map((row) => `${row},`),
      'Saved By Email,saved@acme.co.ke,0799999991,Nairobi,',
      'Saved By Phone,other@phone.co.ke,+254712345678,Kisumu,',
      'Saved By Key,key@dataset.co.ke,0799999993,Nakuru,key-9',
      'Acme Builders Ltd,probable1@example.org,0799999994,Nairobi,',
      'Zebra Logistics,probable2@example.org,0799999995,Mombasa,',
    ].join('\n'))
    const preview = classifyImportRows(rows, existingSets(), buildCsvPlaceId)
    expect(confirmedImportRows(preview, [])).toHaveLength(10)
    const probableIndexes = preview.rows.filter((entry) => entry.status === 'probable-duplicate').map((entry) => entry.index)
    expect(probableIndexes).toHaveLength(2)
    expect(confirmedImportRows(preview, probableIndexes)).toHaveLength(12)
  })

  it('re-import reports 0 new', () => {
    const rows = rowsFromCsv([
      'Business name,Email,Phone,City,dataset_key',
      ...newRows.map((row) => `${row},`),
      'Saved By Email,saved@acme.co.ke,0799999991,Nairobi,',
      'Saved By Phone,other@phone.co.ke,+254712345678,Kisumu,',
      'Saved By Key,key@dataset.co.ke,0799999993,Nakuru,key-9',
      'Acme Builders Ltd,probable1@example.org,0799999994,Nairobi,',
      'Zebra Logistics,probable2@example.org,0799999995,Mombasa,',
    ].join('\n'))
    const first = classifyImportRows(rows, existingSets(), buildCsvPlaceId)
    const written = confirmedImportRows(first, [])
    expect(written).toHaveLength(10)

    // Model the stored state after the import: the 10 written rows now
    // exist in saved_leads with their stable csv: place_ids.
    const after = existingSets()
    for (const row of written) {
      if (row.emailKey) after.emails.add(row.emailKey)
      if (row.phoneKey) after.phones.add(row.phoneKey)
      after.placeIds.add(buildCsvPlaceId(row))
      after.nameCityKeys.add(row.nameCityKey)
    }
    const second = classifyImportRows(rows, after, buildCsvPlaceId)
    expect(second.newCount).toBe(0)
    expect(second.exactDuplicates).toBe(13)
    expect(second.probableDuplicates).toBe(2)
    expect(confirmedImportRows(second, [])).toHaveLength(0)
  })
})

describe('import limits', () => {
  it('caps an upload at 5,000 rows', () => {
    expect(MAX_IMPORT_ROWS).toBe(5000)
  })
})
