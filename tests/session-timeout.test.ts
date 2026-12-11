import { describe, expect, it } from 'vitest'
import {
  ACTIVITY_EVENTS,
  INACTIVITY_MS,
  isInactive,
  latestActivity,
  msUntilTimeout,
  shouldRecordActivity,
} from '@/lib/session-timeout'

describe('session inactivity timeout (11 Dec 2026 sign-out regression)', () => {
  it('keeps the 10-minute inactivity limit', () => {
    expect(INACTIVITY_MS).toBe(10 * 60 * 1000)
  })

  it('does not sign out before the limit, and does at/after it', () => {
    const last = 1_000_000
    expect(isInactive(last, last + INACTIVITY_MS - 1)).toBe(false)
    expect(isInactive(last, last + INACTIVITY_MS)).toBe(true)
    expect(isInactive(last, last + INACTIVITY_MS + 60_000)).toBe(true)
  })

  it('active use keeps pushing the deadline out', () => {
    // Activity every minute for half an hour never reaches the limit.
    let last = 0
    for (let minute = 1; minute <= 30; minute += 1) {
      const now = minute * 60_000
      expect(isInactive(last, now)).toBe(false)
      last = now
    }
  })

  it('computes the remaining time and floors at zero', () => {
    expect(msUntilTimeout(0, 0)).toBe(INACTIVITY_MS)
    expect(msUntilTimeout(0, INACTIVITY_MS - 5_000)).toBe(5_000)
    expect(msUntilTimeout(0, INACTIVITY_MS + 5_000)).toBe(0)
  })

  it('throttles activity recording without losing real activity', () => {
    expect(shouldRecordActivity(1_000, 1_500)).toBe(false)
    expect(shouldRecordActivity(1_000, 2_000)).toBe(true)
    expect(shouldRecordActivity(1_000, 61_000)).toBe(true)
  })

  it('activity in another tab counts (newest timestamp wins)', () => {
    expect(latestActivity(1_000, '5000')).toBe(5_000)
    expect(latestActivity(9_000, '5000')).toBe(9_000)
    expect(latestActivity(null, '5000')).toBe(5_000)
    expect(latestActivity(1_000, null)).toBe(1_000)
  })

  it('ignores corrupt stored activity values', () => {
    expect(latestActivity(1_000, 'not-a-number')).toBe(1_000)
    expect(latestActivity(null, '0')).toBeNull()
    expect(latestActivity(null, null)).toBeNull()
  })

  it('counts pointer, click and wheel activity, not just mouse movement', () => {
    for (const event of ['mousemove', 'mousedown', 'pointerdown', 'click', 'keydown', 'touchstart', 'scroll', 'wheel']) {
      expect(ACTIVITY_EVENTS).toContain(event)
    }
  })
})
