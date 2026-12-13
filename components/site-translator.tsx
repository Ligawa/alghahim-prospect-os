'use client'
import { useEffect } from 'react'
import { translateText, type SiteDictionary } from '@/lib/site-translate'
import type { Locale } from '@/lib/i18n'

const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'] as const
const SKIP = 'script,style,code,pre,textarea,[contenteditable="true"],[data-no-translate]'

/** Phase-2 whole-site translation (Wilson, 13 Dec 2026: "only the sidebar
 * is translated"). Applies the extracted dictionary
 * (messages/phase2/<locale>.json, 2,000+ strings from every page) to all
 * rendered text + placeholder/title/aria-label/alt attributes, observing
 * DOM mutations so client-rendered views, toasts and dialogs translate
 * too. Exact-match only: user data is never rewritten. Originals are
 * remembered so switching language re-translates from English, and
 * English restores the original text. Dictionaries are drafts under
 * native review (badge in the language selector, docs/I18N.md). */
// Module-level so originals survive locale switches: React will not
// rewrite a text node whose virtual text is unchanged, so switching
// sw -> fr/en must restore English from here before re-translating.
const originals = new WeakMap<Text, string>()
const attrOriginals = new WeakMap<Element, Map<string, string>>()

export function SiteTranslator({ locale }: { locale: Locale }) {
  useEffect(() => {
    let dict: SiteDictionary | null = null
    let applying = false
    let cancelled = false

    const restore = () => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
      let n: Node | null
      while ((n = walker.nextNode())) {
        const orig = originals.get(n as Text)
        if (orig !== undefined && n.textContent !== orig) n.textContent = orig
      }
      document.querySelectorAll('*').forEach((el) => {
        attrOriginals.get(el)?.forEach((orig, attr) => {
          if (el.getAttribute(attr) !== orig) el.setAttribute(attr, orig)
        })
      })
    }

    const applyToText = (node: Text) => {
      if (!dict || !node.parentElement || node.parentElement.closest(SKIP)) return
      const current = node.textContent ?? ''
      const known = originals.get(node)
      // React re-rendered this node with fresh English: forget the old original.
      const source = known !== undefined && current === translateText(known, dict) ? known : current
      const translated = translateText(source, dict)
      if (translated !== current) {
        if (known === undefined || source !== known) originals.set(node, source)
        node.textContent = translated
      }
    }
    const applyToAttrs = (el: Element) => {
      if (!dict || el.closest(SKIP)) return
      for (const attr of ATTRS) {
        const current = el.getAttribute(attr)
        if (!current) continue
        let map = attrOriginals.get(el)
        const known = map?.get(attr)
        const source = known !== undefined && current === translateText(known, dict) ? known : current
        const translated = translateText(source, dict)
        if (translated !== current) {
          if (!map) { map = new Map(); attrOriginals.set(el, map) }
          map.set(attr, source)
          el.setAttribute(attr, translated)
        }
      }
    }
    const applyTree = (root: Node) => {
      if (root.nodeType === Node.TEXT_NODE) { applyToText(root as Text); return }
      if (root.nodeType !== Node.ELEMENT_NODE) return
      applyToAttrs(root as Element)
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
      let n: Node | null
      while ((n = walker.nextNode())) applyToText(n as Text)
      ;(root as Element).querySelectorAll('*').forEach(applyToAttrs)
    }
    const run = (fn: () => void) => { applying = true; try { fn() } finally { applying = false } }

    const observer = new MutationObserver((mutations) => {
      if (applying || !dict) return
      run(() => {
        for (const m of mutations) {
          if (m.type === 'characterData') applyToText(m.target as Text)
          else if (m.type === 'attributes') applyToAttrs(m.target as Element)
          else m.addedNodes.forEach(applyTree)
        }
      })
    })

    ;(async () => {
      if (locale === 'en') { run(restore); return }
      const mod = await import(`@/messages/phase2/${locale}.json`)
      if (cancelled) return
      dict = (mod.default ?? mod) as SiteDictionary
      run(() => { restore(); applyTree(document.body) })
      observer.observe(document.body, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: [...ATTRS],
      })
    })()
    return () => { cancelled = true; observer.disconnect() }
  }, [locale])
  return null
}
