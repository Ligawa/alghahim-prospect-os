import { describe, expect, it } from 'vitest'
import {
  dedupePlaces,
  filterPlacesBySource,
  normalizeCompanyName,
  normalizePhone,
  normalizeWebsiteHost,
  parseSourcesParam,
} from '@/lib/search-utils'

describe('parseSourcesParam', () => {
  it('returns all sources when absent', () => {
    expect(parseSourcesParam(null)).toEqual(['east_africa_dataset', 'directory', 'google'])
  })

  it('parses a single source', () => {
    expect(parseSourcesParam('dataset')).toEqual(['east_africa_dataset'])
    expect(parseSourcesParam('google')).toEqual(['google'])
  })

  it('falls back to all sources for unknown values', () => {
    expect(parseSourcesParam('nowhere')).toEqual(['east_africa_dataset', 'directory', 'google'])
  })
})

describe('normalizePhone', () => {
  it('collapses Kenyan formats to the same key', () => {
    expect(normalizePhone('+254 722 208 575')).toBe('722208575')
    expect(normalizePhone('0722208575')).toBe('722208575')
    expect(normalizePhone('254722208575')).toBe('722208575')
  })
})

describe('normalizeWebsiteHost', () => {
  it('strips protocol and www', () => {
    expect(normalizeWebsiteHost('https://www.sheffield.co.ke/')).toBe('sheffield.co.ke')
    expect(normalizeWebsiteHost('sheffieldlogistics.com')).toBe('sheffieldlogistics.com')
  })
})

describe('normalizeCompanyName', () => {
  it('ignores case, punctuation and legal suffixes', () => {
    expect(normalizeCompanyName('Aga Khan University Hospital Ltd')).toBe('aga khan university hospital')
    expect(normalizeCompanyName('AGA KHAN UNIVERSITY HOSPITAL')).toBe('aga khan university hospital')
  })
})

describe('dedupePlaces', () => {
  it('keeps the dataset row when the same business appears in two sources', () => {
    const places = [
      { id: 'google:1', company: 'Aga Khan University Hospital', phone: '+254 20 366 2000', website: 'https://www.aku.edu', source: 'google' },
      { id: 'east-africa:abc', company: 'Aga Khan University Hospital', phone: '020 366 2000', website: 'aku.edu', source: 'east_africa_dataset' },
    ]
    const kept = dedupePlaces(places)
    expect(kept).toHaveLength(1)
    expect(kept[0].id).toBe('east-africa:abc')
  })

  it('keeps distinct branches of one chain', () => {
    const places = [
      { id: 'east-africa:1', company: 'Equity Bank', phone: '+254 763 000 000', website: 'equitybank.co.ke', source: 'east_africa_dataset' },
      { id: 'east-africa:2', company: 'Equity Bank', phone: '+254 763 000 111', website: 'equitybank.co.ke', source: 'east_africa_dataset' },
    ]
    expect(dedupePlaces(places)).toHaveLength(2)
  })

  it('keeps businesses with no shared contact point', () => {
    const places = [
      { id: 'google:1', company: 'Sheffield Cargo Logistics', phone: '', website: '', source: 'google' },
      { id: 'east-africa:1', company: 'Sheffield Cargo Logistics', phone: '', website: '', source: 'east_africa_dataset' },
    ]
    expect(dedupePlaces(places)).toHaveLength(2)
  })
})

describe('filterPlacesBySource', () => {
  it('keeps only the requested sources', () => {
    const places = [
      { id: 'a', company: 'A', source: 'east_africa_dataset' },
      { id: 'b', company: 'B', source: 'google' },
      { id: 'c', company: 'C', source: 'directory' },
    ]
    expect(filterPlacesBySource(places, ['east_africa_dataset']).map((place) => place.id)).toEqual(['a'])
    expect(filterPlacesBySource(places, ['east_africa_dataset', 'directory']).map((place) => place.id)).toEqual(['a', 'c'])
  })
})
