'use client'

import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react'

type TurnstileApi = {
  render: (container: HTMLElement, options: Record<string, unknown>) => string
  reset: (widgetId?: string) => void
  remove: (widgetId: string) => void
}

function turnstileApi(): TurnstileApi | undefined {
  return (window as unknown as { turnstile?: TurnstileApi }).turnstile
}

export type TurnstileWidgetHandle = { reset: () => void }

/** Shared Cloudflare Turnstile widget (signup + login). Renders only when
 * NEXT_PUBLIC_TURNSTILE_SITE_KEY is configured; server fail-closes when
 * the secret is set / site key set without secret in production. */
export const TurnstileWidget = forwardRef<TurnstileWidgetHandle, {
  siteKey: string
  onToken: (token: string) => void
  className?: string
}>(function TurnstileWidget({ siteKey, onToken, className }, ref) {
  const container = useRef<HTMLDivElement | null>(null)
  const widgetId = useRef<string | null>(null)
  const onTokenRef = useRef(onToken)
  onTokenRef.current = onToken

  useImperativeHandle(ref, () => ({
    reset() {
      onTokenRef.current('')
      if (widgetId.current) {
        try { turnstileApi()?.reset(widgetId.current) } catch { /* widget already gone */ }
      }
    },
  }), [])

  useEffect(() => {
    let cancelled = false
    const renderWidget = () => {
      if (cancelled || !container.current || widgetId.current) return
      const api = turnstileApi()
      if (!api) return
      widgetId.current = api.render(container.current, {
        sitekey: siteKey,
        callback: (token: string) => onTokenRef.current(token),
        'expired-callback': () => onTokenRef.current(''),
        'error-callback': () => onTokenRef.current(''),
      })
    }
    if (turnstileApi()) {
      renderWidget()
    } else {
      const existing = document.querySelector<HTMLScriptElement>('script[data-turnstile]')
      const script = existing ?? document.createElement('script')
      script.addEventListener('load', renderWidget)
      if (!existing) {
        script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
        script.async = true
        script.defer = true
        script.dataset.turnstile = 'true'
        document.head.appendChild(script)
      }
    }
    return () => {
      cancelled = true
      if (widgetId.current) {
        try { turnstileApi()?.remove(widgetId.current) } catch { /* widget already gone */ }
        widgetId.current = null
      }
    }
  }, [siteKey])

  return <div ref={container} className={className} role="group" aria-label="Verification check" />
})
