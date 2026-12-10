import { describe, expect, it } from 'vitest'
import { searchLocationTerms } from '@/lib/directory'
import { isPlaceholderEmail, partitionEmails } from '@/lib/email-utils'
import { dedupePlaces, filterPlacesBySource, parseSourcesParam } from '@/lib/search-utils'

describe('searchLocationTerms', () => {
  it('splits city and country from comma-separated locations', () => {
    expect(searchLocationTerms('Nairobi, Kenya')).toEqual(['Nairobi', 'Kenya'])
  })

  it('keeps every word of multi-word locations searchable', () => {
    expect(searchLocationTerms('Dar es Salaam, Tanzania')).toEqual(['Dar', 'es', 'Salaam', 'Tanzania'])
  })
})

describe('search source filtering and placeholder-email tagging', () => {
  const places = [
    { id: 'east-africa:1', company: 'Aga Khan University Hospital', phone: '020 366 2000', website: 'aku.edu', source: 'east_africa_dataset' as const, emails: ['name@example.com'] },
    { id: 'google:1', company: 'Aga Khan University Hospital', phone: '+254 20 366 2000', website: 'https://www.aku.edu', source: 'google' as const, emails: ['info@aku.edu'] },
    { id: 'google:2', company: 'Sheffield Cargo Logistics', phone: '+254 722 000 000', website: 'sheffieldlogistics.com', source: 'google' as const, emails: ['ops@sheffieldlogistics.com'] },
  ]

  it('filters to the requested sources before dedupe', () => {
    const sources = parseSourcesParam('dataset')
    const filtered = filterPlacesBySource(places, sources)
    expect(filtered.map((place) => place.id)).toEqual(['east-africa:1'])
    // The same hospital listed in Google collapses onto the dataset row.
    expect(dedupePlaces(filtered)).toHaveLength(1)
  })

  it('keeps every source when no filter is given, and still dedupes', () => {
    const sources = parseSourcesParam(null)
    expect(dedupePlaces(filterPlacesBySource(places, sources))).toHaveLength(2)
  })

  it('tags placeholder emails instead of presenting them as verified', () => {
    const { real, placeholders } = partitionEmails(places[0].emails)
    expect(real).toEqual([])
    expect(placeholders).toEqual(['name@example.com'])
    expect(isPlaceholderEmail(places[1].emails[0])).toBe(false)
  })
})
