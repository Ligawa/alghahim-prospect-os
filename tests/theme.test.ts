import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  THEME_TOKENS,
  contrastRatio,
  parseThemePreference,
  resolveTheme,
  toggledPreference,
} from '@/lib/theme'

describe('theme resolution and persistence', () => {
  it('stored explicit choice wins over the OS scheme', () => {
    expect(resolveTheme(parseThemePreference('dark'), false)).toBe('dark')
    expect(resolveTheme(parseThemePreference('light'), true)).toBe('light')
  })

  it('falls back to prefers-color-scheme when nothing valid is stored', () => {
    for (const stored of [null, undefined, '', 'sepia', 42]) {
      expect(parseThemePreference(stored)).toBe('system')
      expect(resolveTheme(parseThemePreference(stored), true)).toBe('dark')
      expect(resolveTheme(parseThemePreference(stored), false)).toBe('light')
    }
    expect(resolveTheme('system', true)).toBe('dark')
    expect(resolveTheme('system', false)).toBe('light')
  })

  it('toggling stores the explicit opposite of the resolved theme', () => {
    expect(toggledPreference('dark')).toBe('light')
    expect(toggledPreference('light')).toBe('dark')
  })

  it('no-flash init script reads the same storage key and OS scheme', () => {
    expect(THEME_INIT_SCRIPT).toContain(`localStorage.getItem('${THEME_STORAGE_KEY}')`)
    expect(THEME_INIT_SCRIPT).toContain("matchMedia('(prefers-color-scheme: dark)')")
    expect(THEME_INIT_SCRIPT).toContain("classList.toggle('dark'")
  })
})

describe('orange accent contrast (WCAG AA, 4.5:1 for text)', () => {
  it.each(['light', 'dark'] as const)('%s mode token pairings all pass AA', (mode) => {
    const t = THEME_TOKENS[mode]
    const pairings: [string, string, string][] = [
      ['primary text/links on background', t.primary, t.background],
      ['primary text/links on card', t.primary, t.card],
      ['primary-foreground on primary button', t.primaryForeground, t.primary],
      ['foreground on background', t.foreground, t.background],
      ['foreground on card', t.foreground, t.card],
      ['muted-foreground on background', t.mutedForeground, t.background],
      ['muted-foreground on card', t.mutedForeground, t.card],
      ['accent-foreground on accent', t.accentForeground, t.accent],
      ['focus ring on background', t.ring, t.background],
    ]
    for (const [label, fg, bg] of pairings) {
      expect(contrastRatio(fg, bg), `${mode}: ${label} ${fg} on ${bg}`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('reports the headline orange ratios', () => {
    // Light: deep burnt orange; dark: bright orange. Both AA in both roles.
    expect(contrastRatio(THEME_TOKENS.light.primary, THEME_TOKENS.light.background)).toBeCloseTo(5.68, 1)
    expect(contrastRatio(THEME_TOKENS.light.primaryForeground, THEME_TOKENS.light.primary)).toBeCloseTo(6.0, 1)
    expect(contrastRatio(THEME_TOKENS.dark.primary, THEME_TOKENS.dark.background)).toBeCloseTo(8.27, 1)
    expect(contrastRatio(THEME_TOKENS.dark.primaryForeground, THEME_TOKENS.dark.primary)).toBeCloseTo(7.69, 1)
  })

  it('globals.css tokens match the tested constants', () => {
    const css = readFileSync(new URL('../app/globals.css', import.meta.url), 'utf8')
    const block = (selector: string) => {
      const match = new RegExp(`\\${selector} \\{([^}]*)\\}`).exec(css)
      if (!match) throw new Error(`Missing ${selector} block in globals.css`)
      return match[1]
    }
    const token = (cssBlock: string, name: string) =>
      new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(cssBlock)?.[1].toLowerCase()
    for (const [mode, selector] of [['light', ':root'], ['dark', '.dark']] as const) {
      const cssBlock = block(selector)
      const t = THEME_TOKENS[mode]
      expect(token(cssBlock, 'background')).toBe(t.background)
      expect(token(cssBlock, 'foreground')).toBe(t.foreground)
      expect(token(cssBlock, 'card')).toBe(t.card)
      expect(token(cssBlock, 'primary')).toBe(t.primary)
      expect(token(cssBlock, 'primary-foreground')).toBe(t.primaryForeground)
      expect(token(cssBlock, 'muted-foreground')).toBe(t.mutedForeground)
      expect(token(cssBlock, 'accent')).toBe(t.accent)
      expect(token(cssBlock, 'accent-foreground')).toBe(t.accentForeground)
      expect(token(cssBlock, 'ring')).toBe(t.ring)
      expect(token(cssBlock, 'sidebar-primary')).toBe(t.primary)
    }
  })
})
