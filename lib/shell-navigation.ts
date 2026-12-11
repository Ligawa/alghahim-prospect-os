/**
 * Pure navigation helpers for the Prospect OS shell (components/media-manager).
 *
 * Scroll bug (Wilson, 11 Dec 2026): the shell switches views with local
 * state on a single page — there is no router navigation between e.g.
 * Overview, Companies and Pipeline, and the content scrolls on the window
 * (the sidebar is sticky, the content column has no scroll container).
 * Nothing reset the window scroll, so a view opened after scrolling down
 * another one rendered at the retained offset, mid-page.
 */

export type SettingsTab = 'workspace' | 'account' | 'billing'

/**
 * Account and Billing live inside the single Settings area (Wilson,
 * 11 Dec 2026). Old view names still map onto the right Settings tab so
 * existing links/returns (e.g. the ?billing= payment return, focus-panel
 * actions) keep landing in the right place.
 */
export function settingsTabForView(view: string): SettingsTab | null {
  if (view === 'Account') return 'account'
  if (view === 'Billing') return 'billing'
  if (view === 'Settings') return 'workspace'
  return null
}

/**
 * Decide whether switching views should scroll the content back to the top.
 * - First render (previous === null): never — the browser/Next owns the
 *   initial position (fresh load starts at the top; back-navigation and
 *   #anchor loads restore their own position).
 * - A #hash in the URL means an intentional in-page anchor: preserve it.
 * - Any actual view change resets to the top.
 */
export function shouldResetScroll(previousView: string | null, nextView: string, hash: string): boolean {
  if (previousView === null) return false
  if (hash && hash !== '#') return false
  return previousView !== nextView
}

type ScrollTarget = { scrollTo: (options: { top: number; left: number; behavior: ScrollBehavior }) => void }

/** Instant (non-animated) scroll to the very top of the window. */
export function resetScrollToTop(target?: ScrollTarget | null): void {
  const win = target ?? (typeof window !== 'undefined' ? window : null)
  win?.scrollTo({ top: 0, left: 0, behavior: 'instant' as ScrollBehavior })
}

/** Initials for the header profile avatar, e.g. "Alghahim Admin" -> "AA". */
export function profileInitials(displayName: string, email: string): string {
  const source = displayName.trim() || email.trim()
  if (!source) return '?'
  const words = source.split(/[\s@._-]+/).filter(Boolean)
  const letters = words.slice(0, 2).map((word) => word[0]!.toUpperCase())
  return letters.join('') || '?'
}
