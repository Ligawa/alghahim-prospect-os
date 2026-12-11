import { describe, expect, it, vi } from 'vitest'
import { isMissingColumnError, withProbabilityFallback } from '@/lib/lead-outcomes'

describe('isMissingColumnError', () => {
  it('treats the PostgREST unknown-column and Postgres undefined-column codes as missing', () => {
    expect(isMissingColumnError({ code: 'PGRST204' })).toBe(true)
    expect(isMissingColumnError({ code: '42703' })).toBe(true)
    expect(isMissingColumnError({ code: '42P01' })).toBe(true)
  })

  it('does not treat other errors, or no error, as missing', () => {
    expect(isMissingColumnError({ code: '42501' })).toBe(false)
    expect(isMissingColumnError({ code: '22P02' })).toBe(false)
    expect(isMissingColumnError({ code: null })).toBe(false)
    expect(isMissingColumnError(null)).toBe(false)
    expect(isMissingColumnError(undefined)).toBe(false)
  })
})

describe('withProbabilityFallback', () => {
  it('returns the first result when the column exists, without running the fallback', async () => {
    const withColumn = vi.fn(async () => ({ data: [{ probability: 40 }], error: null as { code?: string | null; message: string } | null }))
    const withoutColumn = vi.fn(async () => ({ data: [{ stage: 'new' }], error: null as { code?: string | null; message: string } | null }))
    const result = await withProbabilityFallback<{ probability?: number; stage?: string }[]>({ with: withColumn, without: withoutColumn })
    expect(result.data).toEqual([{ probability: 40 }])
    expect(result.error).toBeNull()
    expect(withColumn).toHaveBeenCalledTimes(1)
    expect(withoutColumn).not.toHaveBeenCalled()
  })

  it('runs the fallback query when the column is missing and returns its rows', async () => {
    const withColumn = vi.fn(async () => ({ data: null, error: { code: 'PGRST204', message: "Could not find the 'probability' column of 'lead_outcomes' in the schema cache" } }))
    const withoutColumn = vi.fn(async () => ({ data: [{ stage: 'new' }], error: null as { code?: string | null; message: string } | null }))
    const result = await withProbabilityFallback<{ probability?: number; stage?: string }[]>({ with: withColumn, without: withoutColumn })
    expect(result.data).toEqual([{ stage: 'new' }])
    expect(result.error).toBeNull()
    expect(withColumn).toHaveBeenCalledTimes(1)
    expect(withoutColumn).toHaveBeenCalledTimes(1)
  })

  it('does not run the fallback on a different error', async () => {
    const withColumn = vi.fn(async () => ({ data: null, error: { code: '42501', message: 'permission denied for table lead_outcomes' } }))
    const withoutColumn = vi.fn(async () => ({ data: [{ stage: 'new' }], error: null as { code?: string | null; message: string } | null }))
    const result = await withProbabilityFallback<{ probability?: number; stage?: string }[]>({ with: withColumn, without: withoutColumn })
    expect(result.error?.code).toBe('42501')
    expect(withoutColumn).not.toHaveBeenCalled()
  })
})
