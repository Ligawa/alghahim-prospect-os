// Pure inactivity-timeout logic for components/auth-timeout.tsx, kept
// separate so it is unit-testable without a browser.

export const INACTIVITY_MS = 10 * 60 * 1000

// Re-arming the timer on every mousemove is wasteful; activity only needs
// to move the deadline when it is meaningfully newer than the last record.
export const ACTIVITY_THROTTLE_MS = 1000

export const ACTIVITY_STORAGE_KEY = 'prospect-os:last-activity'

export const ACTIVITY_EVENTS = [
  'mousemove',
  'mousedown',
  'pointerdown',
  'click',
  'keydown',
  'touchstart',
  'scroll',
  'wheel',
] as const

/** True when `now` is at least the inactivity limit past `lastActivityAt`. */
export function isInactive(lastActivityAt: number, now: number, limitMs: number = INACTIVITY_MS): boolean {
  return now - lastActivityAt >= limitMs
}

/** Milliseconds until the inactivity deadline; 0 when already past it. */
export function msUntilTimeout(lastActivityAt: number, now: number, limitMs: number = INACTIVITY_MS): number {
  return Math.max(0, lastActivityAt + limitMs - now)
}

/** Whether an activity event should move the recorded last-activity time. */
export function shouldRecordActivity(lastActivityAt: number, now: number): boolean {
  return now - lastActivityAt >= ACTIVITY_THROTTLE_MS
}

/**
 * Merge activity timestamps from this tab and other tabs (localStorage).
 * The newest wins; invalid values are ignored. Returns null when neither
 * side has a usable timestamp.
 */
export function latestActivity(local: number | null, stored: string | null): number | null {
  const parsed = stored === null ? NaN : Number(stored)
  const candidates = [local, Number.isFinite(parsed) && parsed > 0 ? parsed : null].filter(
    (value): value is number => value !== null,
  )
  return candidates.length ? Math.max(...candidates) : null
}
