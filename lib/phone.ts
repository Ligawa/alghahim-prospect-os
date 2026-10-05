const KENYA_MOBILE = /^\+254[17]\d{8}$/

export type PhoneResult = { ok: true; e164: string } | { ok: false; reason: string }

export function normalizeKenyanMobile(raw: string | null | undefined): PhoneResult {
  if (!raw) return { ok: false, reason: 'No phone number on file.' }
  const cleaned = raw.trim().replace(/[\s().-]/g, '')
  let digits = cleaned
  if (digits.startsWith('+')) digits = digits.slice(1)
  else if (digits.startsWith('00')) digits = digits.slice(2)
  if (digits.startsWith('254')) digits = `+${digits}`
  else if (digits.startsWith('0')) digits = `+254${digits.slice(1)}`
  else if (/^[17]\d{8}$/.test(digits)) digits = `+254${digits}`
  else return { ok: false, reason: 'Not a Kenyan number.' }
  if (!KENYA_MOBILE.test(digits)) return { ok: false, reason: 'Not a Kenyan mobile number (landlines cannot receive SMS).' }
  return { ok: true, e164: digits }
}
