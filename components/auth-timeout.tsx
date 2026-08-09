'use client'

import { useEffect } from 'react'
import { createClient } from '@/lib/supabase/client'

const INACTIVITY_MS = 10 * 60 * 1000

export function AuthTimeout() {
  useEffect(() => {
    const supabase = createClient()
    let timer: ReturnType<typeof setTimeout>
    const reset = () => { clearTimeout(timer); timer = setTimeout(() => { void supabase.auth.signOut().then(() => { window.location.href = '/login?reason=timeout' }) }, INACTIVITY_MS) }
    const events = ['mousemove', 'mousedown', 'keydown', 'touchstart', 'scroll']
    events.forEach((event) => window.addEventListener(event, reset, { passive: true }))
    reset()
    return () => { clearTimeout(timer); events.forEach((event) => window.removeEventListener(event, reset)) }
  }, [])
  return null
}
