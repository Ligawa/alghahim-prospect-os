import { describe, expect, it } from 'vitest'
import {
  coerceDatasetFilters,
  countFilterOptions,
  datasetFiltersToParams,
  hasActiveDatasetFilter,
  narrowFilterRows,
  parseBooleanFilter,
  parseDatasetFilters,
  pruneFiltersToOptions,
  type DatasetFilterOptions,
  type DatasetFilterRow,
} from '@/lib/dataset-filters'

function params(entries: Record<string, string>): URLSearchParams {
  return new URLSearchParams(entries)
}

describe('parseDatasetFilters', () => {
  it('parses category, country, region and city, trimmed', () => {
    expect(parseDatasetFilters(params({ category: '  Schools ', country: 'Kenya', region: 'Nairobi', city: 'Nairobi' }))).toEqual({
      category: 'Schools',
      country: 'Kenya',
      region: 'Nairobi',
      city: 'Nairobi',
    })
  })

  it('parses has-* flags from yes/no/true/false/1/0', () => {
    expect(parseDatasetFilters(params({ hasEmail: 'yes', hasWebsite: 'true', hasSocial: '1', hasContactPerson: 'no' }))).toEqual({
      hasEmail: true,
      hasWebsite: true,
      hasSocial: true,
      hasContactPerson: false,
    })
    expect(parseDatasetFilters(params({ hasEmail: 'false', hasWebsite: '0' }))).toEqual({
      hasEmail: false,
      hasWebsite: false,
    })
  })

  it('ignores junk values instead of turning them into filters', () => {
    expect(parseDatasetFilters(params({ category: '   ', hasEmail: 'maybe', hasWebsite: 'sometimes', country: '' }))).toEqual({})
    expect(parseDatasetFilters(params({ hasEmail: 'YES PLEASE', hasSocial: 'y' }))).toEqual({})
  })

  it('caps long values at 100 characters', () => {
    const long = 'a'.repeat(150)
    expect(parseDatasetFilters(params({ category: long })).category).toHaveLength(100)
  })

  it('ignores unknown params', () => {
    expect(parseDatasetFilters(params({ headcount: '10-50', revenue: '1m' }))).toEqual({})
  })
})

describe('parseBooleanFilter', () => {
  it('is strict about what counts as yes or no', () => {
    expect(parseBooleanFilter('yes')).toBe(true)
    expect(parseBooleanFilter('TRUE')).toBe(true)
    expect(parseBooleanFilter('1')).toBe(true)
    expect(parseBooleanFilter('no')).toBe(false)
    expect(parseBooleanFilter('FALSE')).toBe(false)
    expect(parseBooleanFilter('0')).toBe(false)
    expect(parseBooleanFilter(null)).toBeUndefined()
    expect(parseBooleanFilter('')).toBeUndefined()
    expect(parseBooleanFilter('maybe')).toBeUndefined()
    expect(parseBooleanFilter('y')).toBeUndefined()
  })
})

describe('datasetFiltersToParams', () => {
  it('round-trips through parseDatasetFilters', () => {
    const filters = { category: 'Schools', country: 'Kenya', hasEmail: true, hasContactPerson: false }
    expect(parseDatasetFilters(datasetFiltersToParams(filters))).toEqual(filters)
    expect(parseDatasetFilters(datasetFiltersToParams({}))).toEqual({})
  })
})

describe('hasActiveDatasetFilter', () => {
  it('detects any active filter', () => {
    expect(hasActiveDatasetFilter({})).toBe(false)
    expect(hasActiveDatasetFilter({ category: 'Schools' })).toBe(true)
    expect(hasActiveDatasetFilter({ country: 'Kenya', city: 'Nairobi' })).toBe(true)
    expect(hasActiveDatasetFilter({ hasEmail: true })).toBe(true)
    // A "no" is still an active constraint (rows without an email).
    expect(hasActiveDatasetFilter({ hasEmail: false })).toBe(true)
    expect(hasActiveDatasetFilter({ category: undefined, hasWebsite: undefined })).toBe(false)
  })
})

describe('coerceDatasetFilters', () => {
  it('validates a saved value instead of trusting it as-is', () => {
    expect(coerceDatasetFilters({ category: ' Schools ', country: 'Kenya', hasEmail: true })).toEqual({
      category: 'Schools',
      country: 'Kenya',
      hasEmail: true,
    })
    expect(coerceDatasetFilters({ category: 42, hasEmail: 'yes', headcount: '10-50' })).toEqual({})
    expect(coerceDatasetFilters(null)).toEqual({})
    expect(coerceDatasetFilters('Schools')).toEqual({})
    expect(coerceDatasetFilters(undefined)).toEqual({})
  })
})

const rows: DatasetFilterRow[] = [
  { category: 'Schools', country: 'Kenya', region: 'Nairobi', city: 'Nairobi' },
  { category: 'Schools', country: 'Kenya', region: 'Nairobi', city: 'Nairobi' },
  { category: 'Schools', country: 'Kenya', region: 'Nairobi', city: 'Karen' },
  { category: 'Schools', country: 'Kenya', region: 'Rift Valley', city: 'Nakuru' },
  { category: 'Hospitals', country: 'Kenya', region: 'Nairobi', city: 'Nairobi' },
  { category: 'Schools', country: 'Uganda', region: 'Central', city: 'Kampala' },
  { category: 'Schools', country: 'Uganda', region: 'Central', city: 'Kampala' },
  { category: 'Hotels', country: 'Uganda', region: 'Western', city: 'Mbarara' },
  { category: '', country: 'Uganda', region: '', city: null },
  { category: 'schools', country: 'kenya', region: 'Nairobi', city: 'NAIROBI' },
]

describe('countFilterOptions', () => {
  it('counts values per dimension, ordered by count desc', () => {
    const options = countFilterOptions(rows)
    expect(options.categories).toEqual([
      { value: 'Schools', count: 7 },
      { value: 'Hospitals', count: 1 },
      { value: 'Hotels', count: 1 },
    ])
    expect(options.countries).toEqual([
      { value: 'Kenya', count: 6 },
      { value: 'Uganda', count: 4 },
    ])
    expect(options.cities[0]).toEqual({ value: 'Nairobi', count: 4 })
  })

  it('groups values case-insensitively and skips blanks', () => {
    const options = countFilterOptions(rows)
    // "Schools" + "schools" count together; the blank category is skipped.
    expect(options.categories.find((option) => option.value === 'Schools')?.count).toBe(7)
    expect(options.regions.find((option) => option.value === '')).toBeUndefined()
    expect(options.cities.find((option) => option.value === '')).toBeUndefined()
  })

  it('caps each dimension at the given limit', () => {
    const many: DatasetFilterRow[] = Array.from({ length: 5 }, (_, i) => ({
      category: `Category ${i}`,
      country: 'Kenya',
      region: 'Nairobi',
      city: 'Nairobi',
    }))
    expect(countFilterOptions(many, 2).categories).toHaveLength(2)
  })
})

describe('cascading narrowing', () => {
  it('narrows regions to the selected country', () => {
    const kenyan = narrowFilterRows(rows, { country: 'Kenya' })
    const options = countFilterOptions(kenyan)
    expect(options.regions.map((option) => option.value)).toEqual(['Nairobi', 'Rift Valley'])
    expect(options.countries).toEqual([{ value: 'Kenya', count: 6 }])
  })

  it('narrows cities to the selected region', () => {
    const nairobi = narrowFilterRows(rows, { country: 'Kenya', region: 'Nairobi' })
    const options = countFilterOptions(nairobi)
    expect(options.cities).toEqual([
      { value: 'Nairobi', count: 4 },
      { value: 'Karen', count: 1 },
    ])
    expect(options.regions).toEqual([{ value: 'Nairobi', count: 5 }])
  })

  it('matches the parent selection case-insensitively', () => {
    expect(narrowFilterRows(rows, { country: 'KENYA' })).toHaveLength(6)
    expect(narrowFilterRows(rows, { region: 'central' })).toHaveLength(2)
  })
})

describe('pruneFiltersToOptions', () => {
  const options: DatasetFilterOptions = {
    categories: [{ value: 'Schools', count: 6 }],
    countries: [{ value: 'Kenya', count: 6 }],
    regions: [{ value: 'Nairobi', count: 5 }],
    cities: [{ value: 'Nairobi', count: 4 }],
  }

  it('keeps selections the narrowed lists still offer', () => {
    const filters = { category: 'Schools', country: 'Kenya', region: 'Nairobi', city: 'Nairobi', hasEmail: true }
    expect(pruneFiltersToOptions(filters, options)).toEqual(filters)
  })

  it('drops a region and city when the country changes away from them', () => {
    const ugandaOptions: DatasetFilterOptions = {
      categories: [{ value: 'Schools', count: 2 }],
      countries: [{ value: 'Uganda', count: 3 }],
      regions: [{ value: 'Central', count: 2 }],
      cities: [{ value: 'Kampala', count: 2 }],
    }
    expect(
      pruneFiltersToOptions(
        { category: 'Schools', country: 'Kenya', region: 'Nairobi', city: 'Nairobi' },
        ugandaOptions,
      ),
    ).toEqual({ category: 'Schools' })
  })

  it('drops only the city when the region is no longer offered', () => {
    expect(
      pruneFiltersToOptions(
        { country: 'Kenya', region: 'Rift Valley', city: 'Nakuru' },
        options,
      ),
    ).toEqual({ country: 'Kenya' })
  })
})
