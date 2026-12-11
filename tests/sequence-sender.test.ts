import { describe, expect, it } from 'vitest'
import { enrolmentFirstSendAt } from '@/lib/sequence-sender'
import { firstSendAt, isInsideSendingHours, nextSendAtAfterStep } from '@/lib/sequences'

describe('isInsideSendingHours (sequences)', () => {
  it('accepts a weekday morning in Nairobi', () => {
    // Monday 2026-12-14 10:00 EAT = 07:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-14T07:00:00Z'))).toBe(true)
  })

  it('rejects a weekday evening in Nairobi', () => {
    // Monday 2026-12-14 18:00 EAT = 15:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-14T15:00:00Z'))).toBe(false)
  })

  it('rejects Saturday even at midday', () => {
    // Saturday 2026-12-19 12:00 EAT = 09:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-19T09:00:00Z'))).toBe(false)
  })

  it('rejects Sunday', () => {
    // Sunday 2026-12-20 10:00 EAT = 07:00 UTC
    expect(isInsideSendingHours(new Date('2026-12-20T07:00:00Z'))).toBe(false)
  })

  it('accepts exactly 08:00 and rejects exactly 17:00', () => {
    expect(isInsideSendingHours(new Date('2026-12-14T05:00:00Z'))).toBe(true)
    expect(isInsideSendingHours(new Date('2026-12-14T14:00:00Z'))).toBe(false)
  })
})

describe('firstSendAt and nextSendAtAfterStep', () => {
  it('schedules the first step after its delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(firstSendAt(now, 2)).toBe(new Date('2026-12-13T06:00:00Z').toISOString())
  })

  it('schedules the next step after the current step delay', () => {
    const now = new Date('2026-12-11T06:00:00Z')
    expect(nextSendAtAfterStep(now, 3)).toBe(new Date('2026-12-14T06:00:00Z').toISOString())
  })
})

describe('enrolmentFirstSendAt', () => {
  it('returns a valid ISO time at or after now for a zero delay', () => {
    const before = Date.now()
    const sendAt = new Date(enrolmentFirstSendAt(0)).getTime()
    expect(sendAt).toBeGreaterThanOrEqual(before)
    expect(sendAt).toBeLessThanOrEqual(Date.now() + 5000)
  })

  it('returns a time about two days out for a two-day delay', () => {
    const before = Date.now()
    const sendAt = new Date(enrolmentFirstSendAt(2)).getTime()
    expect(sendAt - before).toBeGreaterThanOrEqual(2 * 86400000 - 5000)
    expect(sendAt - before).toBeLessThanOrEqual(2 * 86400000 + 5000)
  })
})
