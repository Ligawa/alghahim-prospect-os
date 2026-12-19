import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { excludePreviouslySeen, parseSearchPagination } from '@/lib/search-utils'

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

describe('parseSearchPagination', () => {
  it('defaults to page 1, 24 per page', () => {
    expect(parseSearchPagination(null, null)).toEqual({ page: 1, limit: 24, offset: 0 })
  })
  it('page 2 offsets by one page', () => {
    expect(parseSearchPagination('2', '24')).toEqual({ page: 2, limit: 24, offset: 24 })
  })
  it('rejects invalid page and limit values', () => {
    for (const [page, limit] of [['0', '24'], ['-1', '24'], ['21', '24'], ['1.5', '24'], ['x', '24'], ['1', '0'], ['1', '51'], ['1', 'x']]) {
      expect(parseSearchPagination(page, limit)).toBeNull()
    }
  })
})

describe('excludePreviouslySeen', () => {
  it('page 2 returns different businesses, cross-source duplicates removed', () => {
    const prior = [
      { id: 'east-africa:1', company: 'Acme Hotel', phone: '+254700000001', source: 'east_africa_dataset' },
      { id: 'google:1', company: 'Beta Clinic', phone: '0700000002', source: 'google' },
    ]
    const current = [
      { id: 'east-africa:2', company: 'Beta Clinic Ltd', phone: '+254700000002', source: 'east_africa_dataset' },
      { id: 'east-africa:3', company: 'Gamma School', phone: '+254700000003', source: 'east_africa_dataset' },
      { id: 'east-africa:3', company: 'Gamma School', phone: '+254700000003', source: 'east_africa_dataset' },
    ]
    expect(excludePreviouslySeen(current, prior).map((place) => place.id)).toEqual(['east-africa:3'])
  })
})

describe('search pagination wiring', () => {
  it('route validates page, offsets dataset, returns hasMore without exact total', () => {
    const route = source('app/api/places/search/route.ts')
    expect(route).toContain('parseSearchPagination')
    expect(route).toContain('cachedImportedSearch(query, location, fetchLimit, JSON.stringify(filters), offset)')
    expect(route).toContain('nextPage: hasMore ? page + 1 : null')
    expect(route).not.toContain('totalMatches')
  })
  it('Neon query uses stable order with offset', () => {
    const db = source('lib/dataset-db.ts')
    expect(db).toContain('order by business_name asc, dataset_key asc')
    expect(db).toContain('limit $11 offset $12')
  })
  it('UI loads more and appends', () => {
    const ui = source('components/media-manager.tsx')
    expect(ui).toContain('Load more businesses')
    expect(ui).toContain("page: String(nextPage)")
    expect(ui).toContain('searchPlaces({ page: searchPage + 1 })')
  })
})
