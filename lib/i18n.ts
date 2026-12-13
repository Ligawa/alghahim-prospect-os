/** Prospect OS i18n foundation (Wilson, 13 Dec 2026).
 * Open-source only: next-intl + in-repo dictionaries (messages/*.json).
 * No paid translation provider. Non-English dictionaries are DRAFTS flagged
 * `_meta.reviewStatus = draft-needs-native-review` until a native/professional
 * reviewer signs them off — do not market a language as fully supported
 * until docs/I18N.md coverage for it is >95% of core strings.
 * Cookie-based locale (no /sw URLs yet; SEO locale routing is phase 3).
 * Billing stays KES regardless of UI language (see lib/billing-plans.ts).
 */
export const LOCALES = ['en', 'sw', 'fr', 'am', 'so', 'rw'] as const
export type Locale = (typeof LOCALES)[number]
export const DEFAULT_LOCALE: Locale = 'en'
export const LOCALE_COOKIE = 'prospect-os-locale'
export const LOCALE_NAMES: Record<Locale, string> = {
  en: 'English', sw: 'Kiswahili', fr: 'Français',
  am: 'አማርኛ', so: 'Soomaali', rw: 'Kinyarwanda',
}
/** BCP-47 tags for Intl date/number formatting per UI locale. */
export const LOCALE_TAGS: Record<Locale, string> = {
  en: 'en-KE', sw: 'sw-KE', fr: 'fr-RW', am: 'am-ET', so: 'so-SO', rw: 'rw-RW',
}
export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value)
}
/** cookie > Accept-Language > English. Pure, for tests. */
export function resolveLocale(cookie: string | null | undefined, acceptLanguage?: string | null): Locale {
  if (isLocale(cookie)) return cookie
  if (acceptLanguage) {
    for (const part of acceptLanguage.split(',')) {
      const tag = part.trim().split(';')[0]?.toLowerCase()
      const base = tag?.split('-')[0]
      if (isLocale(base)) return base
    }
  }
  return DEFAULT_LOCALE
}
/** Map internal view names (state keys, never translated) to nav message keys. */
export const NAV_MESSAGE_KEYS: Record<string, string> = {
  Overview: 'overview', Prospects: 'prospects', Lists: 'lists', Outreach: 'outreach',
  Contacts: 'contacts', Companies: 'companies', Pipeline: 'pipeline', Briefings: 'briefings',
  'Reporting & analytics': 'reporting', Marketing: 'marketing', Support: 'support',
  Automations: 'automations', Meetings: 'meetings', Forms: 'forms',
  'Tasks & activities': 'tasks', Calendar: 'calendar', 'Email integration': 'emailIntegration',
  Documents: 'documents', Team: 'team', Sequences: 'sequences', 'Task queue': 'taskQueue',
  Triage: 'triage', 'Live chat': 'liveChat', 'Data hygiene': 'dataHygiene',
  Sell: 'sell', Understand: 'understand', Grow: 'grow', Manage: 'manage', Engage: 'engage', CRM: 'crm',
}
