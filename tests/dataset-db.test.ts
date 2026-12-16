import { describe, expect, it } from 'vitest'
import { datasetDatabaseConfigured, escapeLike, searchDatasetNeon } from '@/lib/dataset-db'

describe('dataset-db (Neon split)', () => {
  it('escapes LIKE wildcards literally', () => {
    expect(escapeLike('100%_x\\y')).toBe('100\\%\\_x\\\\y')
  })
  it('is unconfigured without DATASET_DATABASE_URL, so callers fall back to Supabase', async () => {
    delete process.env.DATASET_DATABASE_URL
    expect(datasetDatabaseConfigured()).toBe(false)
    await expect(searchDatasetNeon('hotel', ['nairobi'], 10, {})).resolves.toBeNull()
  })
})
