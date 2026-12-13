import { describe, expect, it } from 'vitest'
import { LOCALES, NAV_MESSAGE_KEYS, resolveLocale } from '@/lib/i18n'
import en from '../messages/en.json'
import sw from '../messages/sw.json'
import fr from '../messages/fr.json'
import am from '../messages/am.json'
import so from '../messages/so.json'
import rw from '../messages/rw.json'

const dicts: Record<string, Record<string, unknown>> = { en, sw, fr, am, so, rw }
function flat(o: Record<string, unknown>, p = '', out: Record<string, unknown> = {}) {
  for (const [k, v] of Object.entries(o)) {
    if (k === '_meta') continue
    if (v && typeof v === 'object') flat(v as Record<string, unknown>, `${p}${k}.`, out)
    else out[`${p}${k}`] = v
  }
  return out
}
describe('i18n foundation', () => {
  it('every locale has exactly the English keys, non-empty', () => {
    const enKeys = Object.keys(flat(en)).sort()
    expect(enKeys.length).toBeGreaterThanOrEqual(50)
    for (const locale of LOCALES) {
      const d = flat(dicts[locale])
      expect(Object.keys(d).sort(), locale).toEqual(enKeys)
      for (const k of enKeys) expect(String(d[k]).trim().length, `${locale}:${k}`).toBeGreaterThan(0)
    }
  })
  it('non-English dictionaries are flagged for native review', () => {
    for (const locale of LOCALES.filter((l) => l !== 'en')) {
      expect((dicts[locale]._meta as { reviewStatus: string }).reviewStatus).toBe('draft-needs-native-review')
    }
  })
  it('every nav view maps to a real message key', () => {
    const nav = (en as { nav: Record<string, string> }).nav
    for (const key of Object.values(NAV_MESSAGE_KEYS)) expect(nav[key], key).toBeTruthy()
  })
  it('resolveLocale: cookie wins, then Accept-Language, then English', () => {
    expect(resolveLocale('sw', 'fr-FR')).toBe('sw')
    expect(resolveLocale(null, 'fr-RW,fr;q=0.9,en;q=0.8')).toBe('fr')
    expect(resolveLocale('xx', 'de-DE')).toBe('en')
    expect(resolveLocale(null, null)).toBe('en')
  })
})

import { translateText } from '@/lib/site-translate'
import phase2En from '../messages/phase2/en.json'
import phase2Sw from '../messages/phase2/sw.json'
import phase2Fr from '../messages/phase2/fr.json'
import phase2Am from '../messages/phase2/am.json'
import phase2So from '../messages/phase2/so.json'
import phase2Rw from '../messages/phase2/rw.json'

describe('i18n phase 2 whole-site dictionary', () => {
  const dicts2: Record<string, Record<string, string>> = {
    sw: phase2Sw, fr: phase2Fr, am: phase2Am, so: phase2So, rw: phase2Rw,
  }
  it('extracted every page: >2,000 strings', () => {
    expect(phase2En.length).toBeGreaterThan(2000)
  })
  it('every locale covers exactly the extracted strings, non-empty', () => {
    const enSet = [...phase2En].sort()
    for (const [locale, d] of Object.entries(dicts2)) {
      expect(Object.keys(d).sort(), locale).toEqual(enSet)
      for (const k of phase2En) expect(d[k]?.trim().length, `${locale}:${k}`).toBeGreaterThan(0)
    }
  })
  it('translateText: exact, whitespace, dynamic count, user data untouched', () => {
    const d = { Save: 'Hifadhi', prospects: 'wateja tarajiwa' }
    expect(translateText('Save', d)).toBe('Hifadhi')
    expect(translateText('  Save ', d)).toBe('  Hifadhi ')
    expect(translateText('3 prospects', d)).toBe('3 wateja tarajiwa')
    expect(translateText('Save Ltd — Nairobi', d)).toBe('Save Ltd — Nairobi')
  })
})
