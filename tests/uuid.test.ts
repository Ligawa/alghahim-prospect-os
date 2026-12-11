import { describe, expect, it } from 'vitest'
import { isUuid } from '@/lib/uuid'

describe('isUuid', () => {
  it('accepts a lowercase UUID', () => {
    expect(isUuid('11111111-1111-4111-8111-111111111111')).toBe(true)
  })

  it('accepts an uppercase UUID', () => {
    expect(isUuid('A1B2C3D4-E5F6-4789-8123-456789ABCDEF')).toBe(true)
  })

  it('rejects an East Africa dataset place id', () => {
    expect(isUuid('east-africa:9f2c4a1b8d3e4f5a6b7c8d9e0f1a2b3c')).toBe(false)
  })

  it('rejects a Google place id', () => {
    expect(isUuid('ChIJx27s51eZLh4ARRN7_8G7e0E')).toBe(false)
  })

  it('rejects non-strings and near-misses', () => {
    expect(isUuid(null)).toBe(false)
    expect(isUuid(undefined)).toBe(false)
    expect(isUuid(42)).toBe(false)
    expect(isUuid('11111111-1111-4111-8111')).toBe(false)
    expect(isUuid('11111111111141118111111111111111')).toBe(false)
    expect(isUuid('g1111111-1111-4111-8111-111111111111')).toBe(false)
  })
})
