import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { AmplitudeAnalytics } from '@/components/amplitude-analytics'
import { AuthTimeout } from '@/components/auth-timeout'
import { VoiceSupport } from '@/components/voice-support'
import { THEME_INIT_SCRIPT } from '@/lib/theme'
import { NextIntlClientProvider } from 'next-intl'
import { SiteTranslator } from '@/components/site-translator'
import type { Locale } from '@/lib/i18n'
import { getLocale, getMessages } from 'next-intl/server'
import { headers } from 'next/headers'

export const metadata: Metadata = {
  title: 'Alghahim Prospect OS | Sales CRM',
  description: 'Manage contacts, deal pipelines, outreach, and follow-ups in one sales workspace.',
  generator: 'Alghahim Prospect',
  icons: {
    icon: 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/ChatGPT%20Image%20Aug%209%2C%202026%2C%2008_27_16%20PM-elUsVUhX54VUqF5lnKG4GfzDQ5lc57.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#fdf8f3' },
    { media: '(prefers-color-scheme: dark)', color: '#17110d' },
  ],
}

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const locale = (await getLocale()) as Locale
  const nonce = (await headers()).get('x-nonce') ?? undefined
  return (
    <html lang={locale} suppressHydrationWarning>
      <head>
        {/* Sets the .dark class before first paint: stored choice, else
            prefers-color-scheme. See lib/theme.ts. */}
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="antialiased">
        <NextIntlClientProvider messages={await getMessages()}>{children}<SiteTranslator locale={locale} /></NextIntlClientProvider>
        <AuthTimeout />
        <VoiceSupport />
        {process.env.NODE_ENV === 'production' && <Analytics />}
        <AmplitudeAnalytics />
      </body>
    </html>
  )
}
