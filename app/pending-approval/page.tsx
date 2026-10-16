import Link from 'next/link'

export default function PendingApprovalPage() {
  return <main className="flex min-h-screen items-center justify-center bg-background px-6"><section className="w-full max-w-lg rounded-3xl border border-border bg-card p-8 text-center shadow-sm"><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Application received</p><h1 className="mt-3 text-3xl font-semibold">Your account is under review</h1><p className="mt-4 leading-relaxed text-muted-foreground">Thank you for applying to Alghahim Prospect OS. An administrator is reviewing your details. Once approved, you will receive an approval notification and can sign in to start using our services.</p><Link href="/login" className="mt-7 inline-flex h-11 items-center justify-center rounded-xl bg-primary px-5 text-sm font-medium text-primary-foreground">Check approval status</Link></section></main>
}
