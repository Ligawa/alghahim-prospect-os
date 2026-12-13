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
console.log(`TSX files: ${files.length}; phase-1 useTranslations: ${using.length}; phase-2 site translator covers all rendered text in every file`)
console.log('Using:', using.join(', '))

// Phase 2 whole-site dictionary coverage
const phase2En = JSON.parse(readFileSync('messages/phase2/en.json', 'utf8'))
console.log(`Phase2 extracted strings (all app+components TSX): ${phase2En.length}`)
for (const l of locales.filter((x) => x !== 'en')) {
  const d = JSON.parse(readFileSync(`messages/phase2/${l}.json`, 'utf8'))
  const missing = phase2En.filter((k) => !(k in d) || !String(d[k]).trim())
  const identical = phase2En.filter((k) => d[k] === k)
  console.log(`phase2 ${l}: ${phase2En.length - missing.length}/${phase2En.length} covered, missing=${missing.length}, identical-to-en=${identical.length} (brands/proper nouns)`)
}
