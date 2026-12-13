/** Pure text translation for the phase-2 site dictionary.
 * Dictionary keys are exact extracted English strings/fragments
 * (messages/phase2/en.json); values are the locale translation.
 * Exact-match only (plus a leading/trailing number re-attach) so user
 * data — business names, contact names, notes — is never rewritten. */
export type SiteDictionary = Record<string, string>

export function translateText(raw: string, dict: SiteDictionary): string {
  const trimmed = raw.replace(/\s+/g, ' ').trim()
  if (!trimmed) return raw
  const lead = raw.match(/^\s*/)?.[0] ?? ''
  const trail = raw.match(/\s*$/)?.[0] ?? ''
  const exact = dict[trimmed]
  if (exact !== undefined) return lead + exact + trail
  // Dynamic counts render as one node: "3 prospects", "KES 1,499 / seat"
  // fragments were extracted without the number, so re-attach it.
  const leadNum = trimmed.match(/^([\d][\d,.]*\s+)(.+)$/)
  if (leadNum && dict[leadNum[2]] !== undefined) return lead + leadNum[1] + dict[leadNum[2]] + trail
  const trailNum = trimmed.match(/^(.+?\s)([\d][\d,.]*)$/)
  if (trailNum && dict[trailNum[1].trim()] !== undefined) return lead + dict[trailNum[1].trim()] + ' ' + trailNum[2] + trail
  return raw
}
