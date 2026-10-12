import { NextResponse } from 'next/server'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { PlanKey } from '@/lib/paystack'

export type Tier = 'free' | PlanKey

export type Entitlements = {
  tier: Tier
  label: string
  seats: number
  workspaces: number
  savedLeads: number | null
  monthlySms: number
  sms: boolean
  briefings: boolean
  teamTasks: boolean
}

export const ENTITLEMENTS: Record<Tier, Entitlements> = {
  free: { tier: 'free', label: 'Free', seats: 1, workspaces: 1, savedLeads: 25, monthlySms: 0, sms: false, briefings: false, teamTasks: false },
  starter: { tier: 'starter', label: 'Starter', seats: 1, workspaces: 1, savedLeads: 500, monthlySms: 0, sms: false, briefings: false, teamTasks: false },
  growth: { tier: 'growth', label: 'Growth', seats: 5, workspaces: 1, savedLeads: 5000, monthlySms: 2000, sms: true, briefings: true, teamTasks: true },
  professional: { tier: 'professional', label: 'Professional', seats: 25, workspaces: 5, savedLeads: null, monthlySms: 10000, sms: true, briefings: true, teamTasks: true },
}

const TIER_RANK: Tier[] = ['free', 'starter', 'growth', 'professional']
const PAID_STATUSES = new Set(['active', 'attention', 'non-renewing'])

type Service = SupabaseClient

function resolveTier(subscription: { plan: string; status: string; current_period_end: string | null } | null): Tier {
  if (!subscription || !(subscription.plan in ENTITLEMENTS) || !PAID_STATUSES.has(subscription.status)) return 'free'
  if (subscription.status === 'non-renewing' && subscription.current_period_end && new Date(subscription.current_period_end) < new Date()) return 'free'
  return subscription.plan as Tier
}

export async function getWorkspaceEntitlements(service: Service, workspaceId: string) {
  const { data } = await service.from('workspace_subscriptions').select('plan, status, current_period_end').eq('workspace_id', workspaceId).maybeSingle()
  return ENTITLEMENTS[resolveTier(data)]
}

export async function getUserEntitlements(service: Service, userId: string, roles?: string[]) {
  let query = service.from('workspace_members').select('workspace_id, role').eq('user_id', userId)
  if (roles) query = query.in('role', roles)
  const { data: memberships } = await query
  const ids = (memberships ?? []).map((membership) => membership.workspace_id)
  if (!ids.length) return ENTITLEMENTS.free
  const { data: subscriptions } = await service.from('workspace_subscriptions').select('plan, status, current_period_end').in('workspace_id', ids)
  const best = (subscriptions ?? []).map(resolveTier).reduce<Tier>((top, tier) => (TIER_RANK.indexOf(tier) > TIER_RANK.indexOf(top) ? tier : top), 'free')
  return ENTITLEMENTS[best]
}

function startOfMonth() {
  const now = new Date()
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString()
}

export async function countMonthlySms(service: Service, workspaceId: string) {
  const { count } = await service.from('sms_messages').select('id', { count: 'exact', head: true }).eq('workspace_id', workspaceId).neq('status', 'sending_failed').gte('created_at', startOfMonth())
  return count ?? 0
}

export async function getWorkspaceUsage(service: Service, workspaceId: string, userId: string) {
  const [{ count: seats }, smsThisMonth, { count: savedLeads }, { count: workspaces }] = await Promise.all([
    service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId),
    countMonthlySms(service, workspaceId),
    service.from('saved_leads').select('id', { count: 'exact', head: true }).eq('user_id', userId),
    service.from('workspaces').select('id', { count: 'exact', head: true }).eq('created_by', userId),
  ])
  return { seats: seats ?? 0, smsThisMonth, savedLeads: savedLeads ?? 0, workspaces: workspaces ?? 0 }
}

export function upgradeRequired(message: string) {
  return NextResponse.json({ error: `${message} Upgrade your plan in Billing to continue.`, upgradeRequired: true }, { status: 402 })
}
