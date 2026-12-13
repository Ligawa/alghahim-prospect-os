'use client'
import { useLocale, useTranslations } from 'next-intl'
import { useRouter } from 'next/navigation'
import { LOCALES, LOCALE_COOKIE, LOCALE_NAMES, type Locale } from '@/lib/i18n'

/** Device language selector. Sets the locale cookie and refreshes so the
 * server re-renders with the chosen dictionary. Non-English dictionaries
 * are drafts under native review (see docs/I18N.md) — the badge says so. */
export function LanguageSelector() {
  const locale = useLocale() as Locale
  const t = useTranslations('common')
  const router = useRouter()
  return (
    <label className="flex items-center gap-2 text-sm text-muted-foreground">
      <span className="sr-only">{t('language')}</span>
      <select
        aria-label={t('language')}
        value={locale}
        onChange={(e) => {
          document.cookie = `${LOCALE_COOKIE}=${e.target.value}; path=/; max-age=${60 * 60 * 24 * 365}; samesite=lax`
          router.refresh()
        }}
        className="rounded-lg border border-border bg-background px-2 py-1.5 text-sm text-foreground"
      >
        {LOCALES.map((l) => (
          <option key={l} value={l}>{LOCALE_NAMES[l]}</option>
        ))}
      </select>
      {locale !== 'en' && (
        <span className="hidden rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium xl:inline">
          {t('reviewBadge')}
        </span>
      )}
    </label>
  )
}
