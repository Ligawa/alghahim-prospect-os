// Coverage report: dictionary parity + how many component files use
// translations vs still hardcode UI text. Run: node scripts/i18n-coverage.mjs
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
const locales = ['en', 'sw', 'fr', 'am', 'so', 'rw']
const flat = (o, p = '', out = {}) => {
  for (const [k, v] of Object.entries(o)) {
    if (k === '_meta') continue
    if (v && typeof v === 'object') flat(v, `${p}${k}.`, out)
    else out[`${p}${k}`] = v
  }
  return out
}
const dicts = Object.fromEntries(locales.map((l) => [l, flat(JSON.parse(readFileSync(`messages/${l}.json`, 'utf8')))]))
const enKeys = Object.keys(dicts.en)
console.log(`Dictionary keys (en): ${enKeys.length}`)
for (const l of locales) {
  const missing = enKeys.filter((k) => !(k in dicts[l]))
  const sameAsEn = l === 'en' ? 0 : enKeys.filter((k) => dicts[l][k] === dicts.en[k]).length
  console.log(`${l}: ${enKeys.length - missing.length}/${enKeys.length} keys, missing=${missing.length}, identical-to-en=${sameAsEn}`)
}
const walk = (d) => readdirSync(d).flatMap((f) => {
  const p = join(d, f)
  return statSync(p).isDirectory() ? walk(p) : p.endsWith('.tsx') ? [p] : []
})
const files = [...walk('app'), ...walk('components')]
const using = files.filter((f) => /useTranslations|getTranslations/.test(readFileSync(f, 'utf8')))
console.log(`TSX files: ${files.length}; using translations: ${using.length} (${Math.round((using.length / files.length) * 100)}%)`)
console.log('Using:', using.join(', '))
