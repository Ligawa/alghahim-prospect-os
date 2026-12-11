'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'
import {
  ACTIVITY_EVENTS,
  ACTIVITY_STORAGE_KEY,
  isInactive,
  latestActivity,
  msUntilTimeout,
  shouldRecordActivity,
} from '@/lib/session-timeout'

// Signs the user out after 10 minutes without activity. The limit is
// unchanged; what changed (11 Dec 2026, sign-outs during active use) is
// what counts as activity and when the timer runs:
// - it only arms while a session exists (it mounts in the root layout,
//   including /login, and previously armed before sign-in);
// - pointer/click/wheel/focus and returning to a visible tab count;
// - activity in another Prospect OS tab counts (localStorage + storage);
// - on firing it verifies elapsed wall-clock inactivity, so a throttled
//   background-tab timer or laptop sleep cannot sign out an active user.
export function AuthTimeout() {
  useEffect(() => {
    const supabase = createClient()
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastActivityAt: number | null = null
    let signedIn = false
    let disposed = false

    const storedActivity = () => {
      try {
        return window.localStorage.getItem(ACTIVITY_STORAGE_KEY)
      } catch {
        return null
      }
    }

    const schedule = () => {
      clearTimeout(timer)
      if (!signedIn || lastActivityAt === null) return
      timer = setTimeout(onDeadline, msUntilTimeout(lastActivityAt, Date.now()))
    }

    const onDeadline = () => {
      if (!signedIn || lastActivityAt === null) return
      // Another tab may have been active while this timer was throttled.
      lastActivityAt = latestActivity(lastActivityAt, storedActivity())
      if (lastActivityAt !== null && !isInactive(lastActivityAt, Date.now())) {
        schedule()
        return
      }
      void supabase.auth.signOut().then(() => {
        window.location.href = '/login?reason=timeout'
      })
    }

    const recordActivity = () => {
      if (!signedIn) return
      const now = Date.now()
      if (lastActivityAt !== null && !shouldRecordActivity(lastActivityAt, now)) return
      lastActivityAt = now
      try {
        window.localStorage.setItem(ACTIVITY_STORAGE_KEY, String(now))
      } catch {
        // Storage unavailable (private mode etc.): this tab still works.
      }
      schedule()
    }

    const onStorage = (event: StorageEvent) => {
      if (event.key !== ACTIVITY_STORAGE_KEY || !signedIn) return
      lastActivityAt = latestActivity(lastActivityAt, event.newValue)
      schedule()
    }

    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || !signedIn) return
      lastActivityAt = latestActivity(lastActivityAt, storedActivity())
      if (lastActivityAt !== null && isInactive(lastActivityAt, Date.now())) {
        onDeadline()
      } else {
        // Returning to the tab is activity, but only after the check
        // above: a genuinely idle session still times out on return.
        recordActivity()
      }
    }

    const setSignedIn = (value: boolean) => {
      signedIn = value
      if (signedIn) {
        lastActivityAt = latestActivity(Date.now(), storedActivity())
        // Signing in is activity; never inherit a stale deadline from
        // before sign-in (e.g. time spent on the login page).
        if (lastActivityAt === null || isInactive(lastActivityAt, Date.now())) {
          lastActivityAt = Date.now()
        }
        schedule()
      } else {
        clearTimeout(timer)
      }
    }

    ACTIVITY_EVENTS.forEach((event) => window.addEventListener(event, recordActivity, { passive: true }))
    window.addEventListener('focus', recordActivity)
    window.addEventListener('storage', onStorage)
    document.addEventListener('visibilitychange', onVisibility)

    void supabase.auth.getSession().then(({ data }: { data: { session: unknown } }) => {
      if (!disposed) setSignedIn(Boolean(data.session))
    })
    const { data: subscription } = supabase.auth.onAuthStateChange((_event: string, session: unknown) => {
      if (!disposed) setSignedIn(Boolean(session))
    })

    return () => {
      disposed = true
      clearTimeout(timer)
      ACTIVITY_EVENTS.forEach((event) => window.removeEventListener(event, recordActivity))
      window.removeEventListener('focus', recordActivity)
      window.removeEventListener('storage', onStorage)
      document.removeEventListener('visibilitychange', onVisibility)
      subscription.subscription.unsubscribe()
    }
  }, [])
  return null
}
