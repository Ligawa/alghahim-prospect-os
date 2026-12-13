/**
 * Workspace display currency (Wilson, 13 Dec 2026).
 *
 * Each workspace picks the currency its pipeline/deal/forecast values are
 * shown in. This is display only: deal values are plain numbers, changing
 * the setting relabels/reformats them with NO FX conversion. Subscription
 * billing is separate and stays KES (lib/billing-plans.ts BILLING_CURRENCY).
 */

export const SUPPORTED_CURRENCIES = [
  { code: 'KES', label: 'Kenyan shilling (KES)', locale: 'en-KE' },
  { code: 'UGX', label: 'Ugandan shilling (UGX)', locale: 'en-UG' },
  { code: 'TZS', label: 'Tanzanian shilling (TZS)', locale: 'en-TZ' },
  { code: 'RWF', label: 'Rwandan franc (RWF)', locale: 'en-RW' },
  { code: 'BIF', label: 'Burundian franc (BIF)', locale: 'en-BI' },
  { code: 'SSP', label: 'South Sudanese pound (SSP)', locale: 'en-SS' },
  { code: 'ETB', label: 'Ethiopian birr (ETB)', locale: 'en-ET' },
  { code: 'SOS', label: 'Somali shilling (SOS)', locale: 'en-SO' },
  { code: 'USD', label: 'US dollar (USD)', locale: 'en-US' },
] as const

export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number]['code']

export const DEFAULT_CURRENCY: CurrencyCode = 'KES'

const BY_CODE = new Map<string, (typeof SUPPORTED_CURRENCIES)[number]>(
  SUPPORTED_CURRENCIES.map((currency) => [currency.code, currency]),
)

export function isSupportedCurrency(value: unknown): value is CurrencyCode {
  return typeof value === 'string' && BY_CODE.has(value)
}

/** Normalise any stored/input value to a supported code, defaulting KES. */
export function normaliseCurrency(value: unknown): CurrencyCode {
  return isSupportedCurrency(value) ? value : DEFAULT_CURRENCY
}

export function formatMoney(value: number, code?: string | null): string {
  const currency = BY_CODE.get(normaliseCurrency(code)) ?? SUPPORTED_CURRENCIES[0]
  return new Intl.NumberFormat(currency.locale, {
    style: 'currency',
    currency: currency.code,
    maximumFractionDigits: 0,
    currencyDisplay: 'code',
  }).format(value)
}

/** Suggested default from a free-text geography, for onboarding/settings. */
export function currencyForGeography(geography: string | null | undefined): CurrencyCode {
  const text = String(geography ?? '').toLowerCase()
  if (/\buganda|kampala\b/.test(text)) return 'UGX'
  if (/\btanzania|dar es salaam|zanzibar\b/.test(text)) return 'TZS'
  if (/\brwanda|kigali\b/.test(text)) return 'RWF'
  if (/\bburundi|bujumbura|gitega\b/.test(text)) return 'BIF'
  if (/\bsouth sudan|juba\b/.test(text)) return 'SSP'
  if (/\bethiopia|addis\b/.test(text)) return 'ETB'
  if (/\bsomalia|mogadishu\b/.test(text)) return 'SOS'
  return DEFAULT_CURRENCY
}
