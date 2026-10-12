import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = {
  title: 'Subscription | Alghahim Prospect OS',
  robots: { index: false, follow: false },
}

const COPY = {
  success: { title: 'Payment received', message: 'Your subscription is active and your workspace is ready. Sign in with your email and the password you created.' },
  pending: { title: 'We are confirming your payment', message: 'Your payment is being verified. Your workspace activates automatically within a few minutes. You can sign in now.' },
  failed: { title: 'Payment was not completed', message: 'No charge was made. Open the link in your email again to retry, or contact us for help.' },
} as const

export default async function SubscribeCompletePage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  const { status } = await searchParams
  const copy = COPY[status === 'success' || status === 'pending' ? status : 'failed']
  return (
    <main className="flex min-h-screen items-center justify-center bg-background px-6">
      <div className="w-full max-w-md rounded-3xl border border-border bg-card p-8 text-center">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Alghahim Prospect OS</p>
        <h1 className="mt-3 text-balance text-2xl font-semibold">{copy.title}</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{copy.message}</p>
        <Link href="/login" className="mt-6 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-6 text-sm font-medium text-primary-foreground">Sign in</Link>
        <p className="mt-6 text-xs text-muted-foreground">Need help? Email info@alghahim.co.ke</p>
      </div>
    </main>
  )
}
