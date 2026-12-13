import { NextResponse } from 'next/server'
import { headers } from 'next/headers'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { isUuid } from '@/lib/uuid'
import { normaliseOutcomeLeadIds, withProbabilityFallback } from '@/lib/lead-outcomes'
import { loadSavedProspects } from '@/lib/saved-prospects'
import { loadRecentActivity } from '@/lib/activity-events'
import { resolveSessionUser } from '@/lib/session-user'
import { maskPlaceContact } from '@/lib/dataset-metering'

function workspaceSlug(value: string) { return value.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') }

async function getAllSavedProspects(supabase: Awaited<ReturnType<typeof createServerClient>>, userId: string) {
  // Phase 3 §3.7: merged-away prospects are archived, never deleted,
  // and leave the board/Reports population. The loader falls back to
  // pre-migration columns when the archive columns do not exist yet.
  const { rows } = await loadSavedProspects(supabase as never, userId)
  return rows.filter((row) => !row.archived_at)
}

export async function GET() {
  try {
    const requestHeaders = await headers()
    const domainSlug = requestHeaders.get('x-workspace-slug')
    const supabase = await createServerClient()
    const user = await resolveSessionUser(supabase.auth)
    if (!user) return NextResponse.json({ error: 'Sign in to load dashboard data.' }, { status: 401 })
    const { data: membership } = domainSlug ? await supabase.from('workspace_members').select('workspace_id, workspaces!inner(id, name)').eq('user_id', user.id).limit(100) : await supabase.from('workspace_members').select('workspace_id').eq('user_id', user.id).order('created_at', { ascending: true }).limit(1)
    const domainMembership = Array.isArray(membership) ? membership.find((item) => workspaceSlug(String((item as { workspaces?: { name?: string } }).workspaces?.name ?? '')) === domainSlug) : null
    const workspaceId = domainMembership?.workspace_id ?? (Array.isArray(membership) ? membership[0]?.workspace_id : (membership as { workspace_id?: string } | null)?.workspace_id)
    if (!workspaceId) return NextResponse.json({ error: 'Join a workspace to load dashboard data.' }, { status: 403 })
    // `workspaces.industry` is deliberately NOT selected here: the column
    // does not exist live (no migration adds it), and selecting it failed
    // this whole query with Postgres 42703. The route then returned 503
    // "Workspace module settings are not set up yet", which the workspace
    // view showed as a banner with every count at 0 — even though the
    // missing column has nothing to do with the CRM foundation migration.
    // The workspace list route selects the same columns minus `industry`
    // and works. `industry` is not read anywhere in the UI.
    let { data: workspace, error: workspaceError } = await supabase.from('workspaces').select('id, name, company_name, description, offer, audience, geography, tone, goals, outreach_rules, crm_enabled, currency').eq('id', workspaceId).maybeSingle()
    if (workspaceError && (workspaceError.code === '42703' || workspaceError.code === 'PGRST204')) {
      // Pre-migration (202612130001) fallback: currency defaults KES in UI.
      ;({ data: workspace, error: workspaceError } = await supabase.from('workspaces').select('id, name, company_name, description, offer, audience, geography, tone, goals, outreach_rules, crm_enabled').eq('id', workspaceId).maybeSingle() as { data: typeof workspace; error: typeof workspaceError })
    }
    if (workspaceError) {
      console.error('[dashboard] workspace settings lookup failed', workspaceError)
      const schemaMissing = workspaceError.code === '42703' || workspaceError.code === 'PGRST204'
      return NextResponse.json({
        error: schemaMissing
          ? 'Workspace module settings are not set up yet. Apply the optional CRM foundation migration, then reload.'
          : 'Workspace details could not be loaded.',
      }, { status: schemaMissing ? 503 : 500 })
    }
    const { data: ownProfile } = await createServiceClient().from('profiles').select('avatar_url').eq('id', user.id).maybeSingle()
    const focusUser = { id: user.id, email: user.email, role: user.app_metadata?.role ?? 'sdr', displayName: user.user_metadata?.display_name ?? user.user_metadata?.full_name ?? '', avatarUrl: ownProfile?.avatar_url ?? null }
    const { data: discoveries, error: discoveryError } = await supabase.from('prospect_discoveries').select('lead_id').eq('user_id', user.id).eq('workspace_id', workspaceId)
    if (discoveryError) throw discoveryError
    const discoveredLeadIds = [...new Set((discoveries ?? []).map((row) => row.lead_id))]
    // Discovery ids are a mix of `leads.id` UUIDs and search-result place
    // ids (`east-africa:<dataset_key>`, Google place ids). Comparing a
    // place id against the uuid `leads.id` column throws Postgres 22P02,
    // which would fail this whole dashboard once the workspace query
    // above succeeds — so UUIDs are looked up by `id` and the rest by the
    // text `place_id` column, then merged. Either list may be empty.
    const discoveredUuidIds = discoveredLeadIds.filter(isUuid)
    const discoveredPlaceIds = discoveredLeadIds.filter((value) => !isUuid(value))
    const leadSelect = 'id, place_id, company, industry, location, rating, website, phone, emails, contact_links, maps_url, updated_at'
    async function loadDiscoveredLeads() {
      const queries = []
      if (discoveredUuidIds.length) queries.push(supabase.from('leads').select(leadSelect).in('id', discoveredUuidIds).order('updated_at', { ascending: false }).limit(100))
      if (discoveredPlaceIds.length) queries.push(supabase.from('leads').select(leadSelect).in('place_id', discoveredPlaceIds).order('updated_at', { ascending: false }).limit(100))
      if (!queries.length) return { data: [], error: null }
      const results = await Promise.all(queries)
      const error = results.find((result) => result.error)?.error ?? null
      if (error) return { data: [], error }
      const merged = [...new Map(results.flatMap((result) => result.data ?? []).map((row) => [row.id, row])).values()]
      merged.sort((a, b) => new Date(b.updated_at ?? 0).getTime() - new Date(a.updated_at ?? 0).getTime())
      return { data: merged.slice(0, 100), error: null }
    }
    const [leads, savedRows, tasks, drafts, members, scores, outcomes, contacts] = await Promise.all([
      loadDiscoveredLeads(),
      getAllSavedProspects(supabase, user.id),
      supabase.from('tasks').select('id, title, description, status, priority, due_at, assigned_to, created_by, lead_id, workspace_id, task_type, started_at, completed_at, snoozed_until, outcome, metadata, created_at, updated_at').or(`workspace_id.eq.${workspaceId},assigned_to.eq.${user.id},created_by.eq.${user.id}`).order('due_at', { ascending: true }).limit(100),
      supabase.from('outreach_drafts').select('id, subject, body, status, lead_id, created_at, updated_at').order('updated_at', { ascending: false }).limit(50),
      supabase.from('workspace_members').select('user_id, role, created_at').eq('workspace_id', workspaceId).order('created_at', { ascending: true }),
      supabase.from('lead_scores').select('lead_id, score, qualification, reasons, updated_at').eq('user_id', user.id).order('score', { ascending: false }).limit(100),
      // `lead_outcomes.probability` only exists once migration 202612110001
      // has applied. Select it when it exists and fall back to the same
      // query without it when it does not — a missing column must not fail
      // this whole dashboard (11 Dec 2026: it took down the dashboard,
      // Contacts, Companies and Pipeline board in one go).
      // No `.limit()` here on purpose: the board builds one record per
      // saved prospect from these outcomes, and a cap would make moved
      // deals past the cap default back to New while the forecast (which
      // has no cap) used their real stage.
      withProbabilityFallback({
        with: () => supabase.from('lead_outcomes').select('lead_id, stage, deal_value, probability, next_action, next_action_at, updated_at').eq('user_id', user.id),
        without: () => supabase.from('lead_outcomes').select('lead_id, stage, deal_value, next_action, next_action_at, updated_at').eq('user_id', user.id),
      }),
      // contact_enrichment.lead_id is the saved_leads row id; the client
      // joins these rows to savedLeads by savedLeads[].id, not lead_id.
      supabase.from('contact_enrichment').select('lead_id, contact_name, job_title, email, phone, email_verified, source, updated_at').eq('user_id', user.id).order('updated_at', { ascending: false }).limit(500),
    ])
    const error = [leads, tasks, drafts, members, scores, outcomes, contacts].find((result) => result.error)?.error
    if (error) throw error
    // Activity for the chart + Recent activity panel, scoped to this
    // user's saved prospects and their own actions over the last 7
    // Nairobi days. The previous query was unscoped (no user, workspace
    // or lead filter, user client, limit 12): what it returned depended
    // entirely on RLS, and the chart could never count more than the
    // latest 12 events. See lib/activity-events.ts.
    const service = createServiceClient()
    const activity = await loadRecentActivity(service, {
      userId: user.id,
      savedLeadIds: savedRows.map((row) => row.lead_id),
      savedLeadRowIds: savedRows.map((row) => row.id),
    })
    const { data: authUsers, error: authUsersError } = await service.auth.admin.listUsers({ perPage: 1000 })
    if (authUsersError) throw authUsersError
    const memberIds = (members.data ?? []).map((member) => member.user_id)
    const { data: memberProfiles } = memberIds.length ? await createServiceClient().from('profiles').select('id, avatar_url').in('id', memberIds) : { data: [] }
    const avatarByUser = new Map((memberProfiles ?? []).map((profile) => [profile.id, profile.avatar_url]))
    const memberDetails = (members.data ?? []).map((member) => {
      const authUser = authUsers.users.find((candidate) => candidate.id === member.user_id)
      return { ...member, email: authUser?.email ?? '', display_name: authUser?.user_metadata?.display_name ?? authUser?.user_metadata?.full_name ?? authUser?.email?.split('@')[0] ?? 'Team member', avatar_url: avatarByUser.get(member.user_id) ?? null }
    })
    return NextResponse.json({
      workspace, focusUser,
      leads: (leads.data ?? []).map((lead) => savedRows.some((row) => row.place_id === lead.place_id) ? lead : maskPlaceContact(lead)), savedLeads: savedRows, contacts: contacts.data ?? [], scores: scores.data ?? [], outcomes: normaliseOutcomeLeadIds(outcomes.data ?? [], savedRows), tasks: tasks.data ?? [], drafts: drafts.data ?? [], activity, members: memberDetails,
      metrics: { businesses: leads.data?.length ?? 0, saved: savedRows.length, openTasks: (tasks.data ?? []).filter((task) => !['done', 'completed'].includes(task.status)).length, completedTasks: (tasks.data ?? []).filter((task) => ['done', 'completed'].includes(task.status)).length, completionRate: (tasks.data?.length ?? 0) ? Math.round(((tasks.data ?? []).filter((task) => ['done', 'completed'].includes(task.status)).length / (tasks.data?.length ?? 1)) * 100) : 0, overdueTasks: (tasks.data ?? []).filter((task) => task.due_at && new Date(task.due_at) < new Date() && !['done', 'completed'].includes(task.status)).length, unassignedTasks: (tasks.data ?? []).filter((task) => !task.assigned_to && !['done', 'completed'].includes(task.status)).length, prospectsWithoutNextStep: savedRows.filter((row) => !(tasks.data ?? []).some((task) => task.lead_id === row.lead_id && !['done', 'completed'].includes(task.status))).length, drafts: (drafts.data ?? []).filter((draft) => draft.status === 'draft').length },
      reports: { taskTypes: Object.entries((tasks.data ?? []).reduce<Record<string, number>>((counts, task) => { const type = task.task_type || 'internal'; counts[type] = (counts[type] || 0) + 1; return counts }, {})), activityByType: Object.entries(activity.reduce<Record<string, number>>((counts, event) => { counts[event.event_type] = (counts[event.event_type] || 0) + 1; return counts }, {})), recentActivity: activity.length, outreachDrafts: drafts.data?.length ?? 0 },
    })
  } catch (error) {
    console.error('[v0] dashboard data failed', error)
    return NextResponse.json({ error: 'Dashboard data is temporarily unavailable.' }, { status: 502 })
  }
}
