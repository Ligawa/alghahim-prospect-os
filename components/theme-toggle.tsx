'use client'

import { useCallback, useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import {
  THEME_STORAGE_KEY,
  parseThemePreference,
  resolveTheme,
  toggledPreference,
  type ResolvedTheme,
} from '@/lib/theme'

function currentResolvedTheme(): ResolvedTheme {
  return document.documentElement.classList.contains('dark') ? 'dark' : 'light'
}

function applyTheme(theme: ResolvedTheme) {
  document.documentElement.classList.toggle('dark', theme === 'dark')
  document.documentElement.style.colorScheme = theme
}

/**
 * Light/dark switch for the app header (top-right, next to the profile
 * menu). Initial theme comes from the no-flash inline script in
 * app/layout.tsx (stored choice, else prefers-color-scheme); toggling
 * stores an explicit choice in localStorage so it persists across
 * sessions. Other tabs and OS scheme changes (while no explicit choice
 * is stored) are followed live.
 */
export function ThemeToggle({ className = '' }: { className?: string }) {
  const [theme, setTheme] = useState<ResolvedTheme | null>(null)

  useEffect(() => {
    setTheme(currentResolvedTheme())
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const onSystemChange = (event: MediaQueryListEvent) => {
      const preference = parseThemePreference(window.localStorage.getItem(THEME_STORAGE_KEY))
      if (preference === 'system') {
        const next = resolveTheme(preference, event.matches)
        applyTheme(next)
        setTheme(next)
      }
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key !== THEME_STORAGE_KEY) return
      const next = resolveTheme(parseThemePreference(event.newValue), media.matches)
      applyTheme(next)
      setTheme(next)
    }
    media.addEventListener('change', onSystemChange)
    window.addEventListener('storage', onStorage)
    return () => {
      media.removeEventListener('change', onSystemChange)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const toggle = useCallback(() => {
    const next = toggledPreference(currentResolvedTheme())
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, next)
    } catch {
      // Private-mode storage failure: still switch for this session.
    }
    applyTheme(next)
    setTheme(next)
  }, [])

  const isDark = theme === 'dark'
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={theme === null ? undefined : isDark}
      aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      title={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
      className={`inline-flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${className}`}
    >
      {/* Render both icons and let the .dark class pick, so the button is
          correct before hydration and never flashes the wrong icon. */}
      <Moon className="size-4.5 dark:hidden" aria-hidden="true" />
      <Sun className="hidden size-4.5 dark:block" aria-hidden="true" />
    </button>
  )
}
