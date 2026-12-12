import { NextResponse } from 'next/server'
import type { User } from '@supabase/supabase-js'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { isAdminEmail } from '@/lib/admin-identity'
import { resolveSessionUser } from '@/lib/session-user'

export { ADMIN_EMAIL, isAdminEmail } from '@/lib/admin-identity'

/**
 * Admin access (Wilson, 11 Dec 2026): info@alghahim.co.ke is the owner /
 * super-admin. The owner may add team members with scoped roles
 * (admin_team_members) to help manage functions. Nobody else gets in —
 * a legacy app_admin_roles row alone is not sufficient.
 */
export const ADMIN_TEAM_ROLES = ['admin_manager', 'billing_manager', 'support'] as const
export type AdminTeamRole = (typeof ADMIN_TEAM_ROLES)[number]
export type AdminRole = 'owner' | AdminTeamRole

const ROLE_SCOPES: Record<AdminRole, string[]> = {
  owner: ['*'],
  admin_manager: ['overview', 'users', 'workspaces', 'requests', 'directory', 'analytics', 'exports'],
  billing_manager: ['overview', 'billing', 'analytics', 'exports'],
  support: ['overview', 'requests', 'users'],
}
export function adminRoleCan(role: AdminRole, scope: string): boolean {
  return ROLE_SCOPES[role].includes('*') || ROLE_SCOPES[role].includes(scope)
}

export async function getAdminAccess(): Promise<{ user: User; role: AdminRole } | null> {
  const supabase = await createServerClient()
  const user = (await resolveSessionUser(supabase.auth)) as User | null
  if (!user) return null
  // Admin 2FA (Security PR-E): when ADMIN_REQUIRE_MFA=true, admin APIs
  // require a Supabase MFA-verified session (aal2). Flag-gated so Wilson
  // enrols TOTP first (Supabase Auth > MFA) before switching it on —
  // enabling it before enrolment would lock the owner out of Admin.
  if (process.env.ADMIN_REQUIRE_MFA === 'true') {
    try {
      const { data } = await supabase.auth.getClaims()
      if ((data?.claims as Record<string, unknown> | undefined)?.aal !== 'aal2') return null
    } catch { return null }
  }
  if (isAdminEmail(user.email)) return { user, role: 'owner' }
  const { data } = await createServiceClient().from('admin_team_members').select('role').eq('user_id', user.id).maybeSingle()
  if (data && (ADMIN_TEAM_ROLES as readonly string[]).includes(data.role)) return { user, role: data.role as AdminTeamRole }
  return null
}

export async function getSuperAdmin(): Promise<User | null> {
  return (await getAdminAccess())?.user ?? null
}

/** Owner only (info@alghahim.co.ke): destructive, billing, member and
 * platform-connection actions. Team roles never satisfy this. */
export async function getOwnerAdmin(): Promise<User | null> {
  const access = await getAdminAccess()
  return access?.role === 'owner' ? access.user : null
}

export async function requireAdminApi(scope = 'overview') {
  const access = await getAdminAccess()
  if (!access) return { error: NextResponse.json({ error: 'Admin access is restricted to info@alghahim.co.ke and its appointed team.' }, { status: 403 }) } as const
  if (!adminRoleCan(access.role, scope)) return { error: NextResponse.json({ error: `Your admin role (${access.role}) cannot access ${scope}.` }, { status: 403 }) } as const
  return { user: access.user, role: access.role, service: createServiceClient() } as const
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
