import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import './globals.css'
import { AmplitudeAnalytics } from '@/components/amplitude-analytics'
import { AuthTimeout } from '@/components/auth-timeout'
import { VoiceSupport } from '@/components/voice-support'

export const metadata: Metadata = {
  title: 'Alghahim Prospect OS | Sales CRM',
  description: 'Manage contacts, deal pipelines, outreach, and follow-ups in one sales workspace.',
  generator: 'Alghahim Prospect',
  icons: {
    icon: 'https://hebbkx1anhila5yf.public.blob.vercel-storage.com/ChatGPT%20Image%20Aug%209%2C%202026%2C%2008_27_16%20PM-elUsVUhX54VUqF5lnKG4GfzDQ5lc57.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light',
  themeColor: 'white',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en">
      <body className="antialiased">
        {children}
        <AuthTimeout />
        <VoiceSupport />
        {process.env.NODE_ENV === 'production' && <Analytics />}
        <AmplitudeAnalytics />
      </body>
    </html>
  )
}
