import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * Twilio webhook signature: HMAC-SHA1(auth token, url + sorted
 * key+value params), base64. Fail-closed: no token or no header
 * means the callback is not trusted.
 */
export function twilioSignatureValid(
  url: string,
  params: Record<string, string>,
  signature: string | null,
  authToken: string | undefined = process.env.TWILIO_AUTH_TOKEN,
): boolean {
  if (!authToken || !signature) return false
  const material = url + Object.keys(params).sort().map((key) => key + params[key]).join('')
  const expected = createHmac('sha1', authToken).update(material).digest('base64')
  const a = Buffer.from(signature)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b)
}
