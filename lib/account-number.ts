/**
 * Masked 9-digit account number for display (Wilson, 12 Dec 2026).
 *
 * Deterministically derived from the account/workspace UUID with a
 * 64-bit FNV-1a hash (two differently-seeded passes, xorshift-mixed),
 * mapped into 100000000–999999999. Same ID in -> same number out,
 * every login, on every device; the raw UUID is never shown.
 *
 * Collision note: this is a display mask, not an identifier. With
 * 900M possible numbers, two accounts sharing a displayed number
 * becomes likely only around tens of thousands of accounts
 * (birthday bound), and a collision grants nothing — auth, billing
 * and data access always use the real UUID server-side. Do not use
 * this number as a lookup key.
 */
export function maskedAccountNumber(accountId: string): string {
  const hash = (seed: bigint) => {
    let value = seed
    for (let index = 0; index < accountId.length; index += 1) {
      value ^= BigInt(accountId.charCodeAt(index))
      value = (value * BigInt("0x100000001b3")) & BigInt("0xffffffffffffffff")
    }
    // xorshift finalizer for avalanche across the low bits we sample.
    value ^= value >> BigInt(33)
    value = (value * BigInt("0xff51afd7ed558ccd")) & BigInt("0xffffffffffffffff")
    value ^= value >> BigInt(33)
    return value
  }
  const mixed = hash(BigInt("0xcbf29ce484222325")) ^ hash(BigInt("0x84222325cbf29ce4"))
  const number = BigInt(100000000) + (mixed % BigInt(900000000))
  const digits = number.toString().padStart(9, '0')
  return `${digits.slice(0, 3)} ${digits.slice(3, 6)} ${digits.slice(6)}`
}
