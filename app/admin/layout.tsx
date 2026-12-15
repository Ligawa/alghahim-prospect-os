import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { AdminShell } from '@/components/admin/admin-shell'
import { getAdminAccessDetailed } from '@/lib/admin-auth'

export const metadata: Metadata = { title: 'Platform console | Prospect OS', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const access = await getAdminAccessDetailed()
  if (!access.ok) {
    // An admin stopped only by the MFA gate goes to the code prompt and
    // back, not to a silent bounce home (security leftovers, 12 Dec 2026).
    if (access.reason === 'mfa_required') redirect('/login?mfa=required&next=%2Fadmin')
    redirect('/')
  }
  return <AdminShell email={access.user.email ?? 'Super Admin'}>{children}</AdminShell>
}
