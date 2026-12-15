'use client'

import Script from 'next/script'

const AMPLITUDE_API_KEY = 'ef5a98e8e14687d86b135944d15e6c16'

type AmplitudeWindow = Window & {
  amplitude?: {
    add: (plugin: unknown) => void
    init: (apiKey: string, options?: Record<string, unknown>) => void
  }
  sessionReplay?: { plugin: (options: { sampleRate: number }) => unknown }
}

function initAmplitude() {
  const w = window as AmplitudeWindow
  if (!w.amplitude) return
  // H5: never session-replay or autocapture — the authenticated CRM holds
  // prospect contact details. Marketing pageviews only (see pathname gate).
  w.amplitude.init(AMPLITUDE_API_KEY, { fetchRemoteConfig: false, autocapture: false })
}

export function AmplitudeAnalytics() {
  // H5: load only on public marketing routes, never inside the signed-in app.
  if (typeof window !== 'undefined' && !['/', '/pricing', '/directory'].some((p) => window.location.pathname === p || window.location.pathname.startsWith(`${p}/`))) return null
  return (
    <Script
      src={`https://cdn.amplitude.com/script/${AMPLITUDE_API_KEY}.js`}
      strategy="afterInteractive"
      onLoad={initAmplitude}
    />
  )
}
