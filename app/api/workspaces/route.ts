import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'
import { WORKSPACE_MANAGER_ROLES, countOwnedWorkspaces, getUserEntitlements, upgradeRequired } from '@/lib/entitlements'
import { isSupportedCurrency, normaliseCurrency } from '@/lib/currency'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { data: memberships, error: membershipError } = await supabase.from('workspace_members').select('workspace_id, role').eq('user_id', user.id)
  if (membershipError) return NextResponse.json({ error: membershipError.message }, { status: 500 })
  const workspaceIds = (memberships ?? []).map((membership) => membership.workspace_id)
  const workspaceIdsFilter = workspaceIds.length ? workspaceIds : ['00000000-0000-0000-0000-000000000000']
  // Currency column arrives with migration 202612130001; fall back to the
  // pre-migration column list (currency defaults KES) so a deploy that
  // lands before the migration never breaks workspace loading.
  let { data, error } = await supabase.from('workspaces').select('id, name, company_name, description, offer, audience, geography, tone, goals, outreach_rules, crm_enabled, currency, status, suspended_at, deleted_at, created_at, updated_at').in('id', workspaceIdsFilter).order('created_at', { ascending: true })
  if (error && (error.code === '42703' || error.code === 'PGRST204')) {
    // Lifecycle columns (202612160001) may lag currency (202612130001).
    ;({ data, error } = await supabase.from('workspaces').select('id, name, company_name, description, offer, audience, geography, tone, goals, outreach_rules, crm_enabled, currency, created_at, updated_at').in('id', workspaceIdsFilter).order('created_at', { ascending: true }) as typeof data extends never ? never : { data: typeof data; error: typeof error })
  }
  if (error && (error.code === '42703' || error.code === 'PGRST204')) {
    ;({ data, error } = await supabase.from('workspaces').select('id, name, company_name, description, offer, audience, geography, tone, goals, outreach_rules, crm_enabled, created_at, updated_at').in('id', workspaceIdsFilter).order('created_at', { ascending: true }) as typeof data extends never ? never : { data: typeof data; error: typeof error })
  }
  if (error) {
    console.error('[workspaces] list failed', error)
    const schemaMissing = error.code === '42703' || error.code === 'PGRST204'
    return NextResponse.json({
      error: schemaMissing
        ? 'Workspace module settings are not set up yet. Apply the optional CRM foundation migration, then reload.'
        : 'Workspace settings could not be loaded.',
    }, { status: schemaMissing ? 503 : 500 })
  }
  const roleByWorkspace = new Map((memberships ?? []).map((membership) => [membership.workspace_id, membership.role]))
  const service = createServiceClient()
  const [plan, owned] = await Promise.all([
    getUserEntitlements(service, user.id, WORKSPACE_MANAGER_ROLES),
    countOwnedWorkspaces(service, user.id),
  ])
  return NextResponse.json({
    // Soft-deleted workspaces disappear for members; suspended ones stay
    // listed with their status, and workspace APIs return the clear
    // suspended message via authorizeWorkspace.
    workspaces: (data ?? []).filter((workspace) => (workspace as { status?: string }).status !== 'deleted' && !(workspace as { deleted_at?: string | null }).deleted_at).map((workspace) => ({ ...workspace, currency: normaliseCurrency((workspace as { currency?: string }).currency), role: roleByWorkspace.get(workspace.id) ?? null })),
    workspaceLimit: { owned, limit: plan.workspaces, planLabel: plan.label, atLimit: owned >= plan.workspaces },
  })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const role = String(user.app_metadata?.role ?? '')
  if (role !== 'admin') return NextResponse.json({ error: 'Only workspace admins can create workspaces.' }, { status: 403 })
  const body = await request.json()
  const { name, companyName, description, offer, audience, geography, tone, goals, outreachRules, currency } = body
  if (currency !== undefined && !isSupportedCurrency(currency)) return NextResponse.json({ error: 'Choose a supported workspace currency.' }, { status: 400 })
  if (!String(name ?? '').trim() || !String(companyName ?? '').trim()) return NextResponse.json({ error: 'Workspace and company names are required.' }, { status: 400 })
  const service = createServiceClient()
  const plan = await getUserEntitlements(service, user.id, WORKSPACE_MANAGER_ROLES)
  const ownedWorkspaces = await countOwnedWorkspaces(service, user.id)
  if (ownedWorkspaces >= plan.workspaces) return upgradeRequired(`${plan.label} includes ${plan.workspaces} workspace${plan.workspaces === 1 ? '' : 's'}. Multiple workspaces are available on Professional.`)
  const { data, error } = await supabase.from('workspaces').insert({ created_by: user.id, name: String(name).trim(), company_name: String(companyName).trim(), description: String(description ?? '').trim(), offer: String(offer ?? '').trim(), audience: String(audience ?? '').trim(), geography: String(geography ?? '').trim(), tone: String(tone ?? 'professional').trim(), goals: Array.isArray(goals) ? goals.map(String) : [], outreach_rules: String(outreachRules ?? '').trim(), ...(currency ? { currency } : {}) }).select().single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  const { error: memberError } = await supabase.from('workspace_members').insert({ workspace_id: data.id, user_id: user.id, role: 'workspace_admin' })
  if (memberError) return NextResponse.json({ error: memberError.message }, { status: 500 })
  await recordAuditEvent(createServiceClient(), { actorId: user.id, workspaceId: data.id, eventType: 'workspace_created', metadata: { workspaceName: data.name, companyName: data.company_name } })
  return NextResponse.json({ workspace: { ...data, role: 'workspace_admin' } }, { status: 201 })
}
