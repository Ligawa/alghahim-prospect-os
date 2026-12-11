/**
 * Prospect OS theme: orange brand accent in both light and dark mode.
 *
 * Resolution order: explicit stored choice (localStorage) wins; otherwise
 * the operating system's prefers-color-scheme is the initial default.
 * The resolved theme is applied as a `.dark` class on <html>, which the
 * shadcn/Tailwind v4 CSS-variable tokens in app/globals.css key off
 * (@custom-variant dark). There is no per-account server preference store
 * in the app today, so persistence is per browser/device.
 */

export type ThemePreference = 'light' | 'dark' | 'system'
export type ResolvedTheme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'prospect-os-theme'

export function parseThemePreference(value: unknown): ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system' ? value : 'system'
}

export function resolveTheme(preference: ThemePreference, systemPrefersDark: boolean): ResolvedTheme {
  if (preference === 'light' || preference === 'dark') return preference
  return systemPrefersDark ? 'dark' : 'light'
}

/** Toggling always stores an explicit choice opposite the resolved theme. */
export function toggledPreference(current: ResolvedTheme): Exclude<ThemePreference, 'system'> {
  return current === 'dark' ? 'light' : 'dark'
}

/**
 * Inline script rendered in <head> by app/layout.tsx so the correct theme
 * class is on <html> before first paint (no flash of wrong theme).
 * Keep in sync with parseThemePreference/resolveTheme above.
 */
export const THEME_INIT_SCRIPT = `(function(){try{var p=localStorage.getItem('${THEME_STORAGE_KEY}');var d=p==='dark'||((p!=='light')&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light';}catch(e){}})();`

/**
 * Brand token values mirrored in app/globals.css (tests/theme.test.ts
 * asserts the CSS matches these constants and that every text pairing
 * meets WCAG AA 4.5:1). Orange is deepened in light mode and brightened
 * in dark mode so the same hue passes on both backgrounds:
 *   light primary #b23a08 on #fdf8f3 = 5.68:1, white on it = 6.00:1
 *   dark  primary #fb923c on #17110d = 8.27:1, #2a1503 on it = 7.69:1
 */
export const THEME_TOKENS = {
  light: {
    background: '#fdf8f3',
    foreground: '#221a14',
    card: '#ffffff',
    primary: '#b23a08',
    primaryForeground: '#ffffff',
    mutedForeground: '#6b5d4f',
    accent: '#ffe8d6',
    accentForeground: '#7c2d12',
    ring: '#b23a08',
  },
  dark: {
    background: '#17110d',
    foreground: '#faf3eb',
    card: '#221a14',
    primary: '#fb923c',
    primaryForeground: '#2a1503',
    mutedForeground: '#c4b2a0',
    accent: '#3d2413',
    accentForeground: '#fdba74',
    ring: '#fb923c',
  },
} as const

function channelLuminance(value: number): number {
  const c = value / 255
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(hex: string): number {
  const match = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!match) throw new Error(`Expected #rrggbb colour, got: ${hex}`)
  const n = parseInt(match[1], 16)
  return (
    0.2126 * channelLuminance((n >> 16) & 0xff) +
    0.7152 * channelLuminance((n >> 8) & 0xff) +
    0.0722 * channelLuminance(n & 0xff)
  )
}

export function contrastRatio(foreground: string, background: string): number {
  const [lighter, darker] = [relativeLuminance(foreground), relativeLuminance(background)].sort((a, b) => b - a)
  return (lighter + 0.05) / (darker + 0.05)
}
