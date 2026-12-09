import { describe, expect, it } from 'vitest'
import { searchLocationTerms } from '@/lib/directory'

describe('searchLocationTerms', () => {
  it('splits city and country from comma-separated locations', () => {
    expect(searchLocationTerms('Nairobi, Kenya')).toEqual(['Nairobi', 'Kenya'])
  })

  it('keeps every word of multi-word locations searchable', () => {
    expect(searchLocationTerms('Dar es Salaam, Tanzania')).toEqual(['Dar', 'es', 'Salaam', 'Tanzania'])
  })
})
