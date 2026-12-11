import { NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'

/** The one account allowed into the admin console (Wilson, 11 Dec 2026). */
export const ADMIN_EMAIL = 'info@alghahim.co.ke'

export function isAdminEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === ADMIN_EMAIL
}

/**
 * Hard server-side gate: ONLY info@alghahim.co.ke. A super_admin row in
 * app_admin_roles is no longer sufficient on its own.
 */
export async function getSuperAdmin(): Promise<User | null> {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user || !isAdminEmail(user.email)) return null
  return user
}

export async function requireAdminApi() {
  const user = await getSuperAdmin()
  if (!user) return { error: NextResponse.json({ error: 'Admin access is restricted to info@alghahim.co.ke.' }, { status: 403 }) } as const
  return { user, service: createServiceClient() } as const
}

export const PLAN_KEYS = ['free', 'starter', 'growth', 'professional'] as const
export const WORKSPACE_ROLES = ['workspace_admin', 'manager', 'sdr'] as const
export const SUBSCRIPTION_STATUSES = ['active', 'attention', 'non-renewing', 'cancelled', 'inactive'] as const

export async function listAllAuthUsers(service: ReturnType<typeof createServiceClient>) {
  const users: User[] = []
  for (let page = 1; page <= 10; page++) {
    const { data, error } = await service.auth.admin.listUsers({ page, perPage: 1000 })
    if (error || !data?.users.length) break
    users.push(...data.users)
    if (data.users.length < 1000) break
  }
  return users
}
