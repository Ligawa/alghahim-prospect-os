/**
 * Rate limiting for the public booking page (§3.2) and public forms
 * (§3.3): the existing meetings route pattern — max 4 per hour.
 *
 * Two layers: an in-memory per-IP window (best-effort on serverless,
 * catches bursts on a warm instance) and a database count by visitor
 * email in the route (durable across instances). Neither layer stores
 * a raw IP address.
 */

import { createHash } from 'node:crypto'

export const MAX_PUBLIC_PER_HOUR = 4
const WINDOW_MS = 60 * 60 * 1000

export function ipHashFromRequest(request: Request): string {
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'unknown'
  return createHash('sha256').update(ip).digest('hex')
}

const hits = new Map<string, number[]>()

/** Records a hit and returns true when this key is over the hourly cap. */
export function isRateLimited(key: string, now = Date.now(), max = MAX_PUBLIC_PER_HOUR): boolean {
  const recent = (hits.get(key) ?? []).filter((at) => now - at < WINDOW_MS)
  if (recent.length >= max) {
    hits.set(key, recent)
    return true
  }
  recent.push(now)
  hits.set(key, recent)
  if (hits.size > 5000) {
    for (const [entryKey, times] of hits) {
      if (!times.some((at) => now - at < WINDOW_MS)) hits.delete(entryKey)
    }
  }
  return false
}

/** Pure check used with the durable DB count. */
export function overHourlyCap(countLastHour: number, max = MAX_PUBLIC_PER_HOUR): boolean {
  return countLastHour >= max
}

export function oneHourAgoIso(now = Date.now()): string {
  return new Date(now - WINDOW_MS).toISOString()
}
