import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import { redirect } from 'next/navigation'
import { AdminShell } from '@/components/admin/admin-shell'
import { getSuperAdmin } from '@/lib/admin-auth'

export const metadata: Metadata = { title: 'Platform console | Prospect OS', robots: { index: false, follow: false } }
export const dynamic = 'force-dynamic'

export default async function AdminLayout({ children }: { children: ReactNode }) {
  const admin = await getSuperAdmin()
  if (!admin) redirect('/')
  return <AdminShell email={admin.email ?? 'Super Admin'}>{children}</AdminShell>
}
