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

export type AdminAccessDenial = 'unauthenticated' | 'not_admin' | 'mfa_required'
export type AdminAccessResult =
  | { ok: true; user: User; role: AdminRole }
  | { ok: false; reason: AdminAccessDenial }

/**
 * Admin access with the denial reason kept (security leftovers, 12 Dec
 * 2026): an admin stopped only by the MFA gate must be told to complete
 * two-factor sign-in, not shown the same dead end as a non-admin.
 * Identity is checked before MFA so non-admins never learn the gate state.
 */
export async function getAdminAccessDetailed(): Promise<AdminAccessResult> {
  const supabase = await createServerClient()
  const user = (await resolveSessionUser(supabase.auth)) as User | null
  if (!user) return { ok: false, reason: 'unauthenticated' }
  let role: AdminRole | null = null
  if (isAdminEmail(user.email)) role = 'owner'
  else {
    const { data } = await createServiceClient().from('admin_team_members').select('role').eq('user_id', user.id).maybeSingle()
    if (data && (ADMIN_TEAM_ROLES as readonly string[]).includes(data.role)) role = data.role as AdminTeamRole
  }
  if (!role) return { ok: false, reason: 'not_admin' }
  // Admin 2FA (Security PR-E): when ADMIN_REQUIRE_MFA=true, admin APIs
  // require a Supabase MFA-verified session (aal2). Flag-gated: admins
  // enrol TOTP first (Settings > Account > Two-factor authentication) and
  // prove the login challenge works before Wilson switches it on —
  // enabling it before enrolment would lock the owner out of Admin.
  if (process.env.ADMIN_REQUIRE_MFA === 'true') {
    try {
      const { data } = await supabase.auth.getClaims()
      if ((data?.claims as Record<string, unknown> | undefined)?.aal !== 'aal2') return { ok: false, reason: 'mfa_required' }
    } catch { return { ok: false, reason: 'mfa_required' } }
  }
  return { ok: true, user, role }
}

export async function getAdminAccess(): Promise<{ user: User; role: AdminRole } | null> {
  const access = await getAdminAccessDetailed()
  return access.ok ? { user: access.user, role: access.role } : null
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
  const access = await getAdminAccessDetailed()
  if (!access.ok) {
    if (access.reason === 'mfa_required') {
      return { error: NextResponse.json({ error: 'Complete two-factor sign-in to access Admin.', code: 'mfa_required' }, { status: 403 }) } as const
    }
    return { error: NextResponse.json({ error: 'Admin access is restricted to info@alghahim.co.ke and its appointed team.', code: access.reason }, { status: 403 }) } as const
  }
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
