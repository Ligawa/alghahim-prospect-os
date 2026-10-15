import { NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'

export async function getSuperAdmin(): Promise<User | null> {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: admin } = await createServiceClient().from('app_admin_roles').select('role').eq('user_id', user.id).eq('role', 'super_admin').maybeSingle()
  return admin ? user : null
}

export async function requireAdminApi() {
  const user = await getSuperAdmin()
  if (!user) return { error: NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 }) } as const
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
