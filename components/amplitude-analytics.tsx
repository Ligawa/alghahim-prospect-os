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
  if (w.sessionReplay) {
    w.amplitude.add(w.sessionReplay.plugin({ sampleRate: 1 }))
  }
  w.amplitude.init(AMPLITUDE_API_KEY, { fetchRemoteConfig: true, autocapture: true })
}

export function AmplitudeAnalytics() {
  return (
    <Script
      src={`https://cdn.amplitude.com/script/${AMPLITUDE_API_KEY}.js`}
      strategy="afterInteractive"
      onLoad={initAmplitude}
    />
  )
}
