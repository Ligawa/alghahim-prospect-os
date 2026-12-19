'use client'

import { type FormEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { Activity, CalendarClock, CheckCircle2, ChevronRight, CircleUserRound, ClipboardCheck, ChevronDown, CreditCard, FileText, Inbox, LayoutDashboard, LifeBuoy, ListChecks, Loader2, LogOut, Mail, MapPin, Megaphone, Menu, MessageCircle, MessageSquare, Search, Settings, ShieldCheck, Sparkles, Target, Users, Workflow, X, Zap, BriefcaseBusiness } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isPlaceholderEmail } from '@/lib/email-utils'
import { SEARCH_SOURCE_LABELS, type SearchSource } from '@/lib/search-utils'
import { coerceDatasetFilters, datasetFiltersToParams, hasActiveDatasetFilter, pruneFiltersToOptions, type DatasetFilterOptions, type DatasetFilters } from '@/lib/dataset-filters'
import { LeadNextSteps } from '@/components/lead-next-steps'
import { DraftDetail, TaskDetail } from '@/components/crm-detail-panels'
import { BriefingWorkspace } from '@/components/briefing-workspace'
import type { Briefing } from '@/components/briefing-workspace'
import { WorkspaceSettings } from '@/components/workspace-settings'
import { TaskWorkspace } from '@/components/task-workspace'
import { TeamProductivity } from '@/components/team-productivity'
import { ReportsView } from '@/components/reports-view'
import { SidebarBrand } from '@/components/sidebar-brand'
import { maskedAccountNumber } from '@/lib/account-number'
import { AdminControlCenter } from '@/components/admin-control-center'
import { CampaignWorkspace } from '@/components/campaign-workspace'
import { BillingView } from '@/components/billing-view'
import { MarketingWorkspace } from '@/components/marketing-workspace'
import { CrmWorkspace } from '@/components/crm-workspace'
import { SalesDashboard } from '@/components/sales-dashboard'
import { CalendarWorkspace } from '@/components/calendar-workspace'
import { DocumentsWorkspace } from '@/components/documents-workspace'
import { EmailIntegrationWorkspace } from '@/components/email-integration-workspace'
import { ActivityFeed } from '@/components/activity-feed'
import { ContactDirectory } from '@/components/contact-directory'
import { CompanyDirectory } from '@/components/company-directory'
import { SupportWorkspace } from '@/components/support-workspace'
import { CrmAutomations } from '@/components/crm-automations'
import { BookingPagesWorkspace } from '@/components/booking-pages-workspace'
import { FormsWorkspace } from '@/components/forms-workspace'
import { LiveChatInbox } from '@/components/live-chat-inbox'
import { ListsWorkspace } from '@/components/lists-workspace'
import { SavedSearches } from '@/components/saved-searches'
import { ListPicker, type ListSummary } from '@/components/list-picker'
import { MfaSettings } from '@/components/mfa-settings'
import { CrmSidebar } from '@/components/crm-sidebar'
import { ThemeToggle } from '@/components/theme-toggle'
import { LanguageSelector } from '@/components/language-selector'
import { useTranslations } from 'next-intl'
import { NAV_MESSAGE_KEYS } from '@/lib/i18n'
import { SequencesWorkspace } from '@/components/sequences-workspace'
import { TaskQueueWorkspace } from '@/components/task-queue-workspace'
import { TriageWorkspace } from '@/components/triage-workspace'
import { DataHygieneWorkspace } from '@/components/data-hygiene-workspace'
import { SelfServeOnboarding } from '@/components/self-serve-onboarding'
import { SuppressionManager } from '@/components/suppression-manager'
import { ForecastPanel } from '@/components/forecast-panel'
import type { SavedSearchPayload } from '@/lib/lists'
import { clearDetailReturnMarker, markDetailReturn, normalizeReturnView, profileInitials, readDetailReturnMarker, resetScrollToTop, settingsTabForView, shouldResetScroll, viewUrlForView, type SettingsTab } from '@/lib/shell-navigation'

// Layout effect on the client (reset scroll before paint, no mid-page flash),
// plain effect during SSR to avoid React's server warning.
const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

type Lead = { id: string; place_id?: string | null; company: string; industry: string | null; location: string | null; rating: number | null; website: string | null; phone: string | null; emails: string[] | null; contact_links: string[] | null; maps_url: string | null; contactPerson?: string | null; contactMasked?: boolean; hasEmail?: boolean; hasPhone?: boolean; hasContactPerson?: boolean }
type Workspace = { id: string; name: string; company_name: string; description: string; offer: string; audience: string; geography: string; tone: string; goals: string[]; outreach_rules: string; crm_enabled?: boolean; currency?: string; role?: string | null; industry?: string | null; created_at?: string; updated_at?: string }
type DashboardData = { workspace?: Workspace | null; focusUser?: { id: string; email?: string; role?: string; displayName?: string; avatarUrl?: string | null }; leads: Lead[]; savedLeads: { id: string; lead_id: string; place_id?: string | null; workspace_id?: string | null; company?: string | null; industry?: string | null; location?: string | null; website?: string | null; phone?: string | null; emails?: string[] | null; contact_links?: string[] | null; rating?: number | null; maps_url?: string | null; status: string; notes: string | null }[]; contacts: { lead_id: string; contact_name: string | null; job_title: string | null; email: string | null; phone: string | null; email_verified: boolean; source: string | null }[]; outcomes: { lead_id: string; stage: string; deal_value: number | null; probability: number | null; next_action: string | null; next_action_at: string | null; updated_at: string }[]; tasks: { id: string; title: string; description: string | null; status: string; priority: string; due_at: string | null; assigned_to: string | null; lead_id: string | null; workspace_id?: string | null; task_type?: string | null; outcome?: string | null; snoozed_until?: string | null; created_at: string }[]; drafts: { id: string; subject: string; body: string; status: string; lead_id: string | null; created_at: string; updated_at: string }[]; activity: { id: string; event_type: string; details: Record<string, string>; created_at: string }[]; members: { user_id: string; role: string; display_name: string | null; avatar_url?: string | null }[]; metrics: { businesses: number; saved: number; openTasks: number; completedTasks: number; completionRate: number; overdueTasks: number; unassignedTasks: number; prospectsWithoutNextStep: number; drafts: number }; reports: { taskTypes: [string, number][]; activityByType: [string, number][]; recentActivity: number; outreachDrafts: number } }

type View = 'Overview' | 'CRM' | 'Contacts & companies' | 'Contacts' | 'Companies' | 'Pipeline' | 'Sequences' | 'Task queue' | 'Triage' | 'Support' | 'Automations' | 'Meetings' | 'Forms' | 'Live chat' | 'Data hygiene' | 'Calendar' | 'Email' | 'Email integration' | 'Documents' | 'Briefings' | 'Prospects' | 'Lists' | 'Outreach' | 'Campaigns' | 'Tasks' | 'Tasks & activities' | 'Team' | 'Reports' | 'Reporting & analytics' | 'Admin' | 'Onboarding' | 'Account' | 'Settings' | 'Billing' | 'Marketing'
const nav: { label: View | 'WhatsApp'; icon: typeof Zap; href?: string }[] = [
  { label: 'Overview', icon: LayoutDashboard },
  { label: 'Contacts', icon: BriefcaseBusiness },
  { label: 'Briefings', icon: CalendarClock },
  { label: 'Companies', icon: BriefcaseBusiness },
  { label: 'Pipeline', icon: Target },
  { label: 'Sequences', icon: Mail },
  { label: 'Task queue', icon: ListChecks },
  { label: 'Triage', icon: Inbox },
  { label: 'Support', icon: LifeBuoy },
  { label: 'Automations', icon: Workflow },
  { label: 'Meetings', icon: CalendarClock },
  { label: 'Forms', icon: FileText },
  { label: 'Live chat', icon: MessageSquare },
  { label: 'Data hygiene', icon: Workflow },
  { label: 'Prospects', icon: Users },
  { label: 'Lists', icon: ListChecks },
  { label: 'Outreach', icon: Mail },
  { label: 'WhatsApp', icon: MessageCircle, href: '/whatsapp' },
  { label: 'Email integration', icon: Mail },
  { label: 'Tasks & activities', icon: ClipboardCheck },
  { label: 'Calendar', icon: CalendarClock },
  { label: 'Reporting & analytics', icon: Target },
  { label: 'Documents', icon: FileText },
  { label: 'Team', icon: CircleUserRound },
  { label: 'Marketing', icon: Megaphone },
]
const crmOnlyViews: View[] = ['CRM', 'Contacts & companies', 'Contacts', 'Companies', 'Pipeline', 'Sequences', 'Task queue', 'Triage', 'Support', 'Automations', 'Meetings', 'Forms', 'Live chat', 'Data hygiene', 'Tasks', 'Tasks & activities', 'Reports', 'Reporting & analytics']

export function MediaManager({ taskId, initialView }: { taskId?: string; initialView?: View } = {}) {
  const router = useRouter()
  const [active, setActive] = useState<View>(initialView ?? (taskId ? 'Tasks & activities' : 'Overview'))
  const [data, setData] = useState<DashboardData | null>(null)
  const [query, setQuery] = useState('')
  const [location, setLocation] = useState('')
  const [briefing, setBriefing] = useState<Briefing | null>(null)
  const [workspace, setWorkspace] = useState<Workspace | null>(null)
  const [billingReturn, setBillingReturn] = useState<string | null>(null)
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('workspace')
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef<HTMLDivElement>(null)
  const [marketingReturn, setMarketingReturn] = useState<{ status: string; provider: string; detail: string } | null>(null)
  const [accountReturn, setAccountReturn] = useState<{ status: string; provider: string; detail: string } | null>(null)
  const [outreachTab, setOutreachTab] = useState<'overview' | 'campaigns'>('overview')
  const returnWorkspaceId = useRef<string | null>(null)
  useEffect(() => {
    const search = new URLSearchParams(window.location.search)
    const requestedView = search.get('view')
    const restorableViews: View[] = ['Overview', 'Contacts', 'Companies', 'Pipeline', 'Sequences', 'Task queue', 'Triage', 'Support', 'Automations', 'Meetings', 'Forms', 'Live chat', 'Data hygiene', 'Prospects', 'Lists', 'Outreach', 'Tasks & activities', 'Calendar', 'Email integration', 'Documents', 'Briefings', 'Marketing', 'Team', 'Reporting & analytics', 'Onboarding', 'Settings', 'Account', 'Billing']
    const restoredView = restorableViews.find((view) => view === requestedView)
    if (restoredView) { const tab = settingsTabForView(restoredView); if (tab) { setSettingsTab(tab); setActive('Settings') } else setActive(restoredView) }
    const adminReturn = search.get('restoreAdmin') === '1'
    if (adminReturn) {
      const context = window.sessionStorage.getItem('prospect-os-return-context')
      if (context) {
        try {
          const restored = JSON.parse(context) as { active?: View; workspaceId?: string | null }
          if (restored.active) setActive(restored.active)
          returnWorkspaceId.current = restored.workspaceId ?? null
        } catch (reason) {
          console.error('[navigation] failed to restore workspace context', reason)
        }
        window.sessionStorage.removeItem('prospect-os-return-context')
      }
      window.history.replaceState(null, '', window.location.pathname)
    }
    const integration = search.get('integration')
    if (integration) {
      setAccountReturn({ status: integration, provider: search.get('provider') ?? '', detail: search.get('detail') ?? '' })
      setActive('Email integration')
      window.history.replaceState(null, '', window.location.pathname)
    }
    const marketing = search.get('marketing')
    if (marketing) {
      setMarketingReturn({ status: marketing, provider: search.get('provider') ?? '', detail: search.get('detail') ?? '' })
      setActive('Marketing')
      window.history.replaceState(null, '', window.location.pathname)
      return
    }
    const status = search.get('billing')
    if (status) {
      setBillingReturn(status)
      setSettingsTab('billing')
      setActive('Settings')
      window.history.replaceState(null, '', window.location.pathname)
    }
    // Returning from a detail page: restore the scroll position the user
    // left at, then consume the marker so it can never be reused stale.
    const marker = readDetailReturnMarker()
    if (marker) {
      clearDetailReturnMarker()
      if (restoredView && marker.view === normalizeReturnView(restoredView) && marker.scrollY > 0) {
        const y = marker.scrollY
        requestAnimationFrame(() => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }))
        window.setTimeout(() => { if (window.scrollY < y - 40) window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior }) }, 400)
      }
    }
  }, [])
  const [busy, setBusy] = useState(true)
  const [briefingLoading, setBriefingLoading] = useState(false)
  const [searching, setSearching] = useState(false)
  const [searchResults, setSearchResults] = useState<Lead[]>([])
  const [searchSummary, setSearchSummary] = useState('')
  const [searchPage, setSearchPage] = useState(1)
  const [searchHasMore, setSearchHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [sources, setSources] = useState<SearchSource[]>(['east_africa_dataset', 'directory', 'google'])
  const [filters, setFilters] = useState<DatasetFilters>({})
  const [searchFailed, setSearchFailed] = useState(false)
  const [draftStage, setDraftStage] = useState('')
  const searchHydrated = useRef(false)
  const SEARCH_STATE_KEY = 'prospect-os-search-state'
  // Search results survive switching views: they are saved to session storage
  // and restored when the Prospects view mounts again.
  useEffect(() => {
    try {
      const raw = window.sessionStorage.getItem(SEARCH_STATE_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as { query?: string; location?: string; searchResults?: Lead[]; searchSummary?: string; sources?: SearchSource[]; filters?: DatasetFilters; searchPage?: number; searchHasMore?: boolean }
        if (typeof saved.query === 'string') setQuery(saved.query)
        if (typeof saved.location === 'string') setLocation(saved.location)
        if (Array.isArray(saved.searchResults)) setSearchResults(saved.searchResults)
        if (typeof saved.searchSummary === 'string') setSearchSummary(saved.searchSummary)
        if (Number.isInteger(saved.searchPage)) setSearchPage(saved.searchPage as number)
        if (typeof saved.searchHasMore === 'boolean') setSearchHasMore(saved.searchHasMore)
        if (saved.filters !== undefined) setFilters(coerceDatasetFilters(saved.filters))
        if (Array.isArray(saved.sources) && saved.sources.length) {
          const valid = saved.sources.filter((source): source is SearchSource => ['east_africa_dataset', 'directory', 'google'].includes(source))
          if (valid.length) setSources(valid)
        }
      }
    } catch {
      // A stale or corrupt saved search is ignored; searching still works.
    } finally {
      searchHydrated.current = true
    }
  }, [])
  useEffect(() => {
    if (!searchHydrated.current) return
    try {
      window.sessionStorage.setItem(SEARCH_STATE_KEY, JSON.stringify({ query, location, searchResults, searchSummary, sources, filters, searchPage, searchHasMore }))
    } catch {
      // Session storage may be unavailable; search still works.
    }
  }, [query, location, searchResults, searchSummary, sources, filters, searchPage, searchHasMore])
  const [mobileOpen, setMobileOpen] = useState(false)
  const [savingId, setSavingId] = useState('')
  const [lists, setLists] = useState<ListSummary[]>([])
  const [addingToListId, setAddingToListId] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [actionLead, setActionLead] = useState<Lead | null>(null)
  const [draftReason, setDraftReason] = useState('A practical opportunity to improve their marketing pipeline')
  const [draftBusy, setDraftBusy] = useState(false)
  const [taskBusy, setTaskBusy] = useState(false)
  const [taskDueAt, setTaskDueAt] = useState('')
  const [selectedDraft, setSelectedDraft] = useState<DashboardData['drafts'][number] | null>(null)
  const [selectedTask, setSelectedTaskState] = useState<DashboardData['tasks'][number] | null>(null)
  const setSelectedTask = (task: DashboardData['tasks'][number] | null) => { if (task) { const ret = markDetailReturn('Tasks & activities'); window.location.assign(`/tasks/${task.id}?ret=${ret}`) } else setSelectedTaskState(null) }
  const [invite, setInvite] = useState({ displayName: '', email: '', password: '', role: 'sdr' })
  const [inviteBusy, setInviteBusy] = useState(false)
  const [account, setAccount] = useState<{ email: string; displayName: string; role: string; userId: string; avatarUrl?: string | null } | null>(null)
  const [profileForm, setProfileForm] = useState({ displayName: '', email: '' })
  const [passwordForm, setPasswordForm] = useState({ current: '', password: '', confirm: '' })
  const [accountBusy, setAccountBusy] = useState(false)
  const [isSuperAdmin, setIsSuperAdmin] = useState(false)
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null)
  const [focus, setFocus] = useState<{ eyebrow: string; title: string; summary: string; actions: { label: string; detail: string; view: View }[] } | null>(null)
  const [focusLoading, setFocusLoading] = useState(false)
  const crmEnabled = workspace?.crm_enabled !== false
  // Every view switch opens at the top (Wilson, 11 Dec 2026): views swap via
  // local state on one page, so the window scroll was retained and e.g.
  // Companies/Pipeline opened mid-page. Centralised here so all setActive
  // paths (sidebar, CRM sidebar, search, briefing, returns) are covered.
  const previousView = useRef<string | null>(null)
  useIsomorphicLayoutEffect(() => {
    if (shouldResetScroll(previousView.current, active, window.location.hash)) resetScrollToTop()
    previousView.current = active
  }, [active])
  // Keep the active view in the URL (Wilson, 11 Dec 2026): views swap via
  // local state, so without this every history entry is a bare "/" and
  // Back from a prospect/task detail remounted the shell on Overview.
  // replaceState (not router) so view switches add no history entries.
  useEffect(() => {
    if (!['/', '/prospects', '/tasks'].includes(window.location.pathname)) return
    const effective = active === 'Settings'
      ? settingsTab === 'account' ? 'Account' : settingsTab === 'billing' ? 'Billing' : 'Settings'
      : active
    const url = viewUrlForView(effective) + window.location.hash
    if (window.location.pathname + window.location.search + window.location.hash !== url) {
      window.history.replaceState(null, '', url)
    }
  }, [active, settingsTab])
  useEffect(() => {
    if (!profileMenuOpen) return
    const onPointerDown = (event: MouseEvent) => { if (!profileMenuRef.current?.contains(event.target as Node)) setProfileMenuOpen(false) }
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape') setProfileMenuOpen(false) }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => { document.removeEventListener('mousedown', onPointerDown); document.removeEventListener('keydown', onKeyDown) }
  }, [profileMenuOpen])

  const loadDashboard = async (attempt = 0): Promise<void> => { setBusy(true); setError(''); try { const response = await fetch('/api/dashboard', { cache: 'no-store' }); const contentType = response.headers.get('content-type') ?? ''; const body = contentType.includes('application/json') ? await response.json() : { error: `Dashboard returned an unexpected response (${response.status}).` }; if (!response.ok) { if (attempt < 1 && [401, 502, 503].includes(response.status)) { await new Promise((resolve) => setTimeout(resolve, 350)); return loadDashboard(attempt + 1) } throw new Error(body.error) } setData(body); if (body.workspace) setWorkspace(body.workspace); if (body.focusUser) { const nextAccount = { email: body.focusUser.email ?? '', displayName: body.focusUser.displayName ?? '', role: body.focusUser.role ?? 'sdr', userId: body.focusUser.id, avatarUrl: body.focusUser.avatarUrl ?? null }; setAccount(nextAccount) }; setLastUpdated(new Date()) } catch (reason) { if (attempt < 1) { await new Promise((resolve) => setTimeout(resolve, 350)); return loadDashboard(attempt + 1) } setError(reason instanceof Error ? reason.message : 'Dashboard data is unavailable.') } finally { if (attempt === 0) setBusy(false) } }
  useEffect(() => { loadDashboard(); fetch('/api/admin/overview', { cache: 'no-store' }).then((response) => setIsSuperAdmin(response.ok)).catch(() => setIsSuperAdmin(false)); fetch('/api/workspaces').then((r) => { if (!r.ok) throw new Error('Workspace settings unavailable.') ; return r.json() }).then((body) => { const items: Workspace[] = body.workspaces ?? []; setWorkspace((current) => { const selectedId = returnWorkspaceId.current ?? current?.id; return items.find((item) => item.id === selectedId) ?? current ?? items[0] ?? null }) }).catch((reason) => { console.error('[workspace] failed to load workspace settings', reason) }); (async () => { const { createClient } = await import('@/lib/supabase/client'); const { data } = await createClient().auth.getUser(); if (data.user) { const displayName = String(data.user.user_metadata?.display_name ?? data.user.user_metadata?.full_name ?? ''); const nextAccount = { email: data.user.email ?? '', displayName, role: String(data.user.app_metadata?.role ?? 'sdr'), userId: data.user.id }; setAccount((current) => ({ ...nextAccount, avatarUrl: current?.userId === nextAccount.userId ? current?.avatarUrl ?? null : null })); setProfileForm({ displayName, email: nextAccount.email }) } })() }, [])
  useEffect(() => { const refreshDashboard = () => { void loadDashboard() }; window.addEventListener('crm-dashboard-refresh', refreshDashboard); return () => window.removeEventListener('crm-dashboard-refresh', refreshDashboard) }, [])
  useEffect(() => { if (!crmEnabled && crmOnlyViews.includes(active)) setActive('Overview') }, [active, crmEnabled])
  async function generateFocus(nextData = data, nextWorkspace = workspace, nextAccount = account) { if (!nextData || !nextWorkspace || !nextAccount || focusLoading) return; setFocusLoading(true); try { const response = await fetch('/api/ai/focus', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace: nextWorkspace, user: nextAccount, recentSearches: nextData.activity.slice(0, 8), tasks: nextData.tasks.filter((task) => !['done', 'completed'].includes(task.status)).slice(0, 12), metrics: nextData.metrics }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Focus generation failed'); setFocus(body.focus) } catch { const openTasks = nextData.tasks.filter((task) => !['done', 'completed'].includes(task.status)); setFocus({ eyebrow: `${nextWorkspace.name ?? 'Workspace'} focus`, title: openTasks[0]?.title ?? (nextData.metrics.saved ? `Work the ${nextData.metrics.saved} saved prospects` : 'Start with a focused prospect search'), summary: openTasks[0]?.description ?? `You have ${nextData.metrics.businesses} discovered prospects, ${nextData.metrics.saved} saved prospects, and ${nextData.metrics.openTasks} open tasks.`, actions: [{ label: 'Review prospects', detail: `${nextData.metrics.businesses} discoveries are available in your workspace.`, view: 'Prospects' }, { label: 'Open tasks', detail: `${nextData.metrics.openTasks} tasks need attention.`, view: 'Tasks' }] }) } finally { setFocusLoading(false) } }
  const leads = data?.leads ?? []
  const savedIds = new Set((data?.savedLeads ?? []).flatMap((row) => [row.lead_id, row.place_id].filter((value): value is string => Boolean(value))))
  const filteredLeads = useMemo(() => leads.filter((lead) => `${lead.company} ${lead.industry ?? ''} ${lead.location ?? ''}`.toLowerCase().includes(query.toLowerCase())), [leads, query])

  async function searchPlaces(overrides?: { query?: string; location?: string; filters?: DatasetFilters; page?: number }) { const nextQuery = overrides?.query ?? query; const nextLocation = overrides?.location ?? location; const nextFilters = overrides?.filters ?? filters; const nextPage = overrides?.page ?? 1; const append = nextPage > 1; if (!nextQuery.trim() || !nextLocation.trim()) { setError('Enter a business type and location to search for prospects.'); setActive('Prospects'); return } if (append) setLoadingMore(true); else setSearching(true); setError(''); setNotice(''); if (!append) setSearchSummary(''); setSearchFailed(false); try { const searchParams = new URLSearchParams({ query: nextQuery, location: nextLocation, limit: '24', page: String(nextPage), sources: sources.join(',') }); datasetFiltersToParams(nextFilters).forEach((value, key) => searchParams.set(key, value)); const response = await fetch(`/api/places/search?${searchParams}`, { cache: 'no-store', signal: AbortSignal.timeout(15000) }); const contentType = response.headers.get('content-type') ?? ''; const body = contentType.includes('application/json') ? await response.json() : { error: response.status === 404 ? 'The prospect search service is unavailable on this deployment. Please redeploy the latest version.' : `Prospect search returned an unexpected response (${response.status}).` }; if (!response.ok) throw new Error(body.error); const returned = Array.isArray(body.places) ? body.places as Lead[] : []; const unique = Array.from(new Map(returned.map((lead) => [lead.id, lead])).values()); setSearchPage(nextPage); setSearchHasMore(Boolean(body.hasMore)); setSearchResults((current) => append ? Array.from(new Map([...current, ...unique].map((lead) => [lead.id, lead])).values()) : unique); if (unique.length && workspace?.id) { void fetch('/api/prospects/discover', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId: workspace.id, query: nextQuery, location: nextLocation, leadIds: unique.map((lead) => lead.id) }) }).then(async (discoveryResponse) => { if (!discoveryResponse.ok) throw new Error('Could not record search results in this workspace.'); await loadDashboard() }).catch((reason) => console.error('[v0] prospect discovery sync failed', reason)) } const warnings = Array.isArray(body.warnings) ? body.warnings.filter((warning: unknown): warning is string => typeof warning === 'string') : []; const filterNote = typeof body.filterNote === 'string' ? body.filterNote : ''; const noteSuffix = [filterNote, ...warnings].filter(Boolean).join(' '); setSearchSummary(unique.length ? `${append ? 'More businesses loaded.' : 'Search complete.'} ${body.hasMore ? 'Use Load more businesses to keep browsing matching results.' : 'You have reached the end of matching results.'} Save individual prospects to your pipeline when ready.${noteSuffix ? ` ${noteSuffix}` : ''}` : append ? 'No more businesses found for this search.' : `Search complete: no businesses found in ${nextLocation}.${noteSuffix ? ` ${noteSuffix}` : ''}`); setActive('Prospects'); if (!unique.length) setNotice('Try a broader business type or nearby location.') } catch (reason) { setSearchFailed(true); setError(reason instanceof DOMException && reason.name === 'TimeoutError' ? 'Prospect search timed out after 15 seconds. Please retry.' : reason instanceof Error ? reason.message : 'Business search failed.') } finally { setSearching(false); setLoadingMore(false) } }
  async function generateBriefing() { setBriefingLoading(true); setError(''); try { const response = await fetch('/api/ai/briefing', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspace, leads: filteredLeads, tasks: data?.tasks ?? [], drafts: data?.drafts ?? [] }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error || 'Briefing generation failed.'); setBriefing(body.briefing); setNotice('Daily briefing generated successfully.'); setActive('Briefings'); if (workspace) await fetch('/api/briefings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId: workspace.id, briefing: body.briefing, model: body.model, sourceSnapshot: { leads: filteredLeads.length, tasks: data?.tasks?.length ?? 0, drafts: data?.drafts?.length ?? 0 } }) }) } catch (reason) { setError(reason instanceof Error ? reason.message : 'Briefing generation failed.') } finally { setBriefingLoading(false) } }
  async function saveProspect(leadId: string) { setSavingId(leadId); setError(''); setNotice(''); try { const response = await fetch('/api/prospects/save', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId }) }); const body = await response.json(); if (!response.ok) throw new Error(body.requestId ? `${body.error || 'Unable to save prospect.'} Reference: ${body.requestId}.` : body.error || 'Unable to save prospect.'); await loadDashboard(); openProspect(body.savedLead?.lead_id ?? leadId, 'Prospects') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to save prospect.') } finally { setSavingId('') } }
  // Phase 1 §3.3: the user's lists, loaded once the workspace is known and
  // shared with Companies and the search results for "Add to list".
  const loadLists = async (workspaceId?: string) => {
    if (!workspaceId) return
    try {
      const response = await fetch(`/api/lists?workspaceId=${encodeURIComponent(workspaceId)}`, { cache: 'no-store' })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'Lists could not be loaded.')
      setLists((body.lists ?? []).map((list: { id: string; name: string }) => ({ id: list.id, name: list.name })))
    } catch (reason) {
      console.error('[lists] failed to load lists', reason)
    }
  }
  useEffect(() => { if (workspace?.id) void loadLists(workspace.id) }, [workspace?.id])
  async function addToList(listId: string, leadId: string) {
    const workspaceId = workspace?.id ?? data?.workspace?.id
    if (!workspaceId) { setError('A workspace is required to add a prospect to a list.'); return }
    setAddingToListId(leadId)
    setError('')
    setNotice('')
    try {
      const response = await fetch(`/api/lists/${encodeURIComponent(listId)}/members`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ workspaceId, leadId }),
      })
      const body = await response.json()
      if (!response.ok) throw new Error(body.error ?? 'The prospect could not be added to the list.')
      const listName = lists.find((list) => list.id === listId)?.name ?? 'the list'
      setNotice(body.alreadyMember ? 'That prospect is already on this list.' : `Prospect added to "${listName}".`)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The prospect could not be added to the list.')
    } finally {
      setAddingToListId('')
    }
  }
  // Phase 1 §3.4: re-running a saved search restores its query, location
  // and filters into the panel AND triggers the search with that exact set.
  async function runSavedSearch(payload: SavedSearchPayload) {
    setQuery(payload.query)
    setLocation(payload.location)
    setFilters(payload.filters)
    await searchPlaces(payload)
  }
  async function generateDraft() {
    if (!actionLead) return
    setDraftBusy(true)
    setDraftStage('Reading business details…')
    setError('')
    setNotice('')
    // Draft generation is one long AI call, so the button shows where it is
    // instead of a bare "Drafting…" for 30–90 seconds.
    const stageTimers = [
      setTimeout(() => setDraftStage('Writing your draft…'), 8000),
      setTimeout(() => setDraftStage('Saving to Outreach…'), 25000),
    ]
    try {
      const aiResponse = await fetch('/api/ai/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ workspaceId: workspace?.id, company: actionLead.company, industry: actionLead.industry, location: actionLead.location, website: actionLead.website, reason: draftReason }), signal: AbortSignal.timeout(60000) })
      const aiBody = await aiResponse.json()
      if (!aiResponse.ok) throw new Error(aiBody.error)
      const saveResponse = await fetch('/api/outreach/draft', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: actionLead.id, workspaceId: workspace?.id, subject: aiBody.subject, draftBody: aiBody.body, model: aiBody.model }) })
      const saveBody = await saveResponse.json()
      if (!saveResponse.ok) throw new Error(saveBody.error)
      setNotice('Draft created and saved to Outreach.')
      await loadDashboard()
      setActive('Outreach')
    } catch (reason) {
      setError(reason instanceof DOMException && reason.name === 'TimeoutError' ? 'Draft generation timed out after 60 seconds. Please retry.' : reason instanceof Error ? reason.message : 'Unable to create outreach draft.')
    } finally {
      stageTimers.forEach((timer) => clearTimeout(timer))
      setDraftBusy(false)
      setDraftStage('')
    }
  }
  async function createFollowUp() { if (!actionLead) return; setTaskBusy(true); setError(''); setNotice(''); try { const response = await fetch('/api/tasks', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: actionLead.id, title: `Offer ${draftReason.trim() || 'a tailored solution'} to ${actionLead.company}`, description: `Use AI to prepare the offer, engage the customer, record the conversation outcome, and move the deal forward.`, dueAt: taskDueAt ? new Date(taskDueAt).toISOString() : null, priority: 'medium', taskType: 'email', workspaceId: workspace?.id }) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setNotice('Follow-up task scheduled.'); await loadDashboard(); setActive('Tasks & activities') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to schedule follow-up.') } finally { setTaskBusy(false) } }
  async function updateProfile(event: FormEvent) { event.preventDefault(); setAccountBusy(true); setError(''); setNotice(''); try { const response = await fetch('/api/account/change-request', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profileForm) }); const body = await response.json().catch(() => ({})); if (!response.ok) throw new Error(body.error ?? 'Could not send request.'); setNotice(body.message ?? 'Change request sent to the admin team.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to send change request.') } finally { setAccountBusy(false) } }
  async function updatePassword(event: FormEvent) { event.preventDefault(); if (passwordForm.password.length < 12 || passwordForm.password !== passwordForm.confirm) { setError('Use at least 12 characters and make both passwords match.'); return } setAccountBusy(true); setError(''); setNotice(''); try { const { createClient } = await import('@/lib/supabase/client'); const client = createClient(); const { error: verifyError } = await client.auth.signInWithPassword({ email: account?.email ?? '', password: passwordForm.current }); if (verifyError) throw new Error('Current password is incorrect.'); const { error: updateError } = await client.auth.updateUser({ password: passwordForm.password }); if (updateError) throw updateError; setPasswordForm({ current: '', password: '', confirm: '' }); setNotice('Password updated. You may need to sign in again on other devices.') } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to update your password.') } finally { setAccountBusy(false) } }
  async function inviteUser(event: FormEvent) { event.preventDefault(); setInviteBusy(true); setError(''); setNotice(''); try { const response = await fetch('/api/admin/invite', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(invite) }); const body = await response.json(); if (!response.ok) throw new Error(body.error); setNotice(`${invite.displayName} was invited successfully.`); setInvite({ displayName: '', email: '', password: '', role: 'sdr' }); await loadDashboard() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to invite user.') } finally { setInviteBusy(false) } }
  async function signOut() { setAccountBusy(true); setError(''); try { const { createClient } = await import('@/lib/supabase/client'); const { error: signOutError } = await createClient().auth.signOut({ scope: 'local' }); if (signOutError) throw signOutError; router.replace('/login'); router.refresh() } catch (reason) { setError(reason instanceof Error ? reason.message : 'Unable to sign out. Please try again.') } finally { setAccountBusy(false) } }
  const switchView = (view: View) => {
    // The next-steps panel only belongs on the Prospects view.
    setActionLead(null)
    // Account and Billing live inside the single Settings area.
    const tab = settingsTabForView(view)
    if (tab) setSettingsTab(tab)
    const mapped = view === 'CRM' || view === 'Contacts & companies' ? 'Companies'
      : view === 'Campaigns' ? 'Outreach'
        : view === 'Tasks' ? 'Tasks & activities'
          : view === 'Reports' ? 'Reporting & analytics'
            : view === 'Email' ? 'Email integration'
              : tab ? 'Settings'
                : view
    if (!crmEnabled && crmOnlyViews.includes(mapped)) {
      setError('CRM is turned off for this workspace. An owner or admin can enable it in Settings.')
      setMobileOpen(false)
      return
    }
    if (mapped === 'Prospects') {
      // Set the view locally as well as navigating: Next reuses the
      // shell component across / and /prospects, so initialView alone
      // left "Back to Prospecting" on Contacts until reload (11 Dec).
      setActive('Prospects')
      router.push('/prospects')
      setMobileOpen(false)
      return
    }
    // Re-clicking the current view is still a navigation: back to the top.
    if (mapped === active) resetScrollToTop()
    setActive(mapped)
    if (view === 'Campaigns') setOutreachTab('campaigns')
    setMobileOpen(false)
  }
  const openProspect = (leadId: string, from: View = active) => {
    // Mark the in-app navigation so the detail page's Back returns here
    // (filters/search/scroll intact) instead of a generic Overview.
    const ret = markDetailReturn(from)
    const params = new URLSearchParams({ from, ret })
    const workspaceId = workspace?.id ?? data?.workspace?.id
    if (workspaceId) params.set('workspaceId', workspaceId)
    router.push(`/prospects/${encodeURIComponent(leadId)}?${params}`)
    setMobileOpen(false)
  }

  const tNav = useTranslations('nav')
  const tCommon = useTranslations('common')
  const navLabel = (label: string) => (NAV_MESSAGE_KEYS[label] ? tNav(NAV_MESSAGE_KEYS[label] as never) : label)
  const activeTitle = active === 'CRM' || active === 'Contacts & companies'
    ? 'Companies'
    : active === 'Pipeline' ? 'Deals / pipeline'
      : active === 'Prospects' ? 'Prospecting'
        : active === 'Onboarding' ? 'Getting started'
          : active
  const navItems = (...labels: (View | 'WhatsApp')[]) => labels.flatMap((label) => {
    const item = nav.find((candidate) => candidate.label === label)
    return item ? [item] : []
  })
  const navGroups = [
    { title: 'Sell', items: [...navItems('Overview', 'Prospects', 'Lists', 'Outreach', 'WhatsApp'), ...(crmEnabled ? navItems('Contacts', 'Companies', 'Pipeline') : [])] },
    { title: 'Understand', items: [...navItems('Briefings'), ...(crmEnabled ? navItems('Reporting & analytics') : [])] },
    { title: 'Grow', items: navItems('Marketing') },
    { title: 'Manage', items: [...(crmEnabled ? navItems('Support', 'Automations', 'Meetings', 'Forms', 'Tasks & activities') : []), ...navItems('Calendar', 'Email integration', 'Documents', 'Team')] },
  ]
  // The CRM has its own sidebar (Wilson, 11 Dec 2026): when the user is in a
  // CRM view, the aside shows CRM navigation plus a way back to prospecting.
  const inCrm = crmEnabled && ['CRM', 'Contacts & companies', 'Contacts', 'Companies', 'Pipeline', 'Sequences', 'Task queue', 'Triage', 'Reports', 'Reporting & analytics', 'Support', 'Automations', 'Meetings', 'Forms', 'Live chat', 'Data hygiene', 'Tasks', 'Tasks & activities'].includes(active)

  const checklistSignals = {
    workspaceProfileComplete: Boolean(workspace?.description?.trim() && workspace?.offer?.trim() && workspace?.audience?.trim()),
    planActive: false,
    savedProspects: data?.savedLeads.length ?? 0,
    lists: lists.length,
    sequences: 0,
    templates: 0,
    emailConnected: false,
    teamMembers: data?.members.length ?? 0,
    bookingPages: 0,
    liveChatEnabled: false,
  }
  const checklist = (forceOpen = false) => (
    <SelfServeOnboarding
      workspaceId={workspace?.id ?? data?.workspace?.id ?? null}
      fallbackSignals={checklistSignals}
      onNavigate={(view) => switchView(view as View)}
      compact={!forceOpen}
    />
  )

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="flex min-h-screen">
        <aside className={`fixed inset-y-0 left-0 z-20 flex h-screen max-h-screen w-64 flex-col overflow-hidden border-r border-border bg-card transition-transform lg:sticky lg:top-0 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center justify-between border-b border-border px-5 py-5">
            <SidebarBrand accountId={account?.userId} />
            <button className="rounded-lg p-2 hover:bg-muted lg:hidden" onClick={() => setMobileOpen(false)} aria-label={tCommon('closeNavigation')}><X className="size-4" /></button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col p-3">
            {inCrm ? <CrmSidebar active={active} onNavigate={(view) => switchView(view)} onBackToProspecting={() => switchView('Prospects')} /> : (
            <nav className="min-h-0 flex-1 overflow-y-auto">
              {navGroups.map((group) => <section key={group.title} className="mb-4">
                <p className="mb-2 px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{navLabel(group.title)}</p>
                <div className="flex flex-col gap-0.5">
                  {group.items.map(({ label, icon: Icon, href }) => <SidebarItem key={label} label={navLabel(label)} icon={Icon} active={active === label || label === 'Companies' && (active === 'CRM' || active === 'Contacts & companies')} onClick={() => href ? router.push(href) : switchView(label as View)} badge={label === 'Prospects' ? data?.savedLeads.length : label === 'Tasks & activities' ? data?.metrics.overdueTasks : label === 'Outreach' ? data?.metrics.drafts : undefined} />)}
                </div>
              </section>)}
              {isSuperAdmin && <div className="mb-4"><p className="mb-2 px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">Platform</p><SidebarItem label="Admin" icon={ShieldCheck} active={false} onClick={() => { window.sessionStorage.setItem('prospect-os-return-context', JSON.stringify({ active, workspaceId: workspace?.id ?? data?.workspace?.id ?? null })); window.location.href = '/admin' }} /></div>}
            </nav>
            )}
            {/* Account + billing live under Settings; the signed-in user and
                log out live in the top-right header profile menu. */}
            <div className="mt-3 border-t border-border pt-3">
              <button onClick={() => switchView('Onboarding')} aria-current={active === 'Onboarding' ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted hover:text-foreground ${active === 'Onboarding' ? 'bg-muted text-foreground' : 'text-muted-foreground'}`}><ListChecks className="size-4" />Getting started</button>
              <button onClick={() => switchView('Settings')} aria-current={active === 'Settings' ? 'page' : undefined} className={`flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm hover:bg-muted hover:text-foreground ${active === 'Settings' ? 'bg-muted text-foreground' : 'text-muted-foreground'}`}><Settings className="size-4" />{tCommon('settings')}</button>
            </div>
          </div>
        </aside>

        {mobileOpen && <button className="fixed inset-0 z-10 bg-foreground/20 lg:hidden" onClick={() => setMobileOpen(false)} aria-label={tCommon('closeNavigation')} />}
        <section className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-border bg-background/95 px-5 py-3 backdrop-blur lg:px-8">
            <div className="flex items-center gap-3">
              <button className="rounded-lg p-2 hover:bg-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label={tCommon('openNavigation')}><Menu className="size-5" /></button>
              <div><p className="text-xs text-muted-foreground">{workspace?.name ?? 'Your workspace'}</p><h1 className="text-lg font-semibold tracking-tight">{activeTitle}</h1></div>
            </div>
            <div className="flex items-center gap-2 sm:gap-3">
              <Button onClick={generateBriefing} disabled={busy} variant="outline" size="sm" className="hidden min-[420px]:inline-flex">{busy ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Sparkles data-icon="inline-start" />} Daily briefing</Button>
              <LanguageSelector />
              <ThemeToggle />
              <div className="relative" ref={profileMenuRef}>
                <button type="button" onClick={() => setProfileMenuOpen((open) => !open)} aria-haspopup="menu" aria-expanded={profileMenuOpen} aria-label="Account menu" className="flex items-center gap-2.5 rounded-full py-1 pl-1 pr-2 text-left hover:bg-muted">
                  <span className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-xs font-semibold text-primary-foreground" aria-hidden="true">{account?.avatarUrl ? <img src={account.avatarUrl} alt="" className="size-full object-cover" /> : account ? profileInitials(account.displayName, account.email) : <CircleUserRound className="size-5" />}</span>
                  <span className="hidden min-w-0 md:block"><span className="block max-w-40 truncate text-sm font-medium leading-tight">{account?.displayName || 'My account'}</span><span className="block max-w-40 truncate text-xs leading-tight text-muted-foreground">{account?.email || 'Workspace member'}</span></span>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                </button>
                {profileMenuOpen && (
                  <div role="menu" aria-label="Account" className="absolute right-0 top-full z-30 mt-2 w-64 rounded-xl border border-border bg-card p-1.5 shadow-lg">
                    <div className="border-b border-border px-3 py-2.5">
                      <p className="truncate text-sm font-medium">{account?.displayName || 'My account'}</p>
                      <p className="truncate text-xs text-muted-foreground">{account?.email || 'Workspace member'}{account?.role ? ` · ${account.role}` : ''}</p>
                    </div>
                    <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); switchView('Onboarding') }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><ListChecks className="size-4" />Getting started checklist</button>
                    <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); switchView('Settings') }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><Settings className="size-4" />{tCommon('settings')}</button>
                    <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); switchView('Account') }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><CircleUserRound className="size-4" />Account</button>
                    <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); switchView('Billing') }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground"><CreditCard className="size-4" />Billing</button>
                    <button type="button" role="menuitem" onClick={() => { setProfileMenuOpen(false); void signOut() }} disabled={accountBusy} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-destructive/10 hover:text-destructive disabled:opacity-50"><LogOut className="size-4" />Log out</button>
                  </div>
                )}
              </div>
            </div>
          </header>

          <div className="mx-auto max-w-[1480px] space-y-4 p-5 lg:p-7">
            {error && <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive"><span>{error}</span>{searchFailed && <Button size="sm" variant="outline" onClick={() => void searchPlaces()}>Retry search</Button>}</div>}
            {notice && <p role="status" className="rounded-lg border border-primary/30 bg-primary/5 px-4 py-3 text-sm text-primary">{notice}</p>}
            {actionLead && active === 'Prospects' && <LeadNextSteps lead={actionLead} reason={draftReason} onReason={setDraftReason} dueAt={taskDueAt} onDueAt={setTaskDueAt} onDraft={generateDraft} onTask={createFollowUp} draftBusy={draftBusy} draftStatus={draftStage} taskBusy={taskBusy} onClose={() => setActionLead(null)} />}
            {selectedDraft && <DraftDetail draft={selectedDraft} company={leads.find((lead) => lead.id === selectedDraft.lead_id)?.company} onClose={() => setSelectedDraft(null)} />}
            {selectedTask && <TaskDetail task={selectedTask} company={leads.find((lead) => lead.id === selectedTask.lead_id)?.company} onClose={() => setSelectedTask(null)} />}

            {crmEnabled && active === 'Contacts' && <ContactDirectory contacts={data?.contacts ?? []} companies={data?.savedLeads ?? []} onDiscover={() => switchView('Prospects')} onOpenProspect={(leadId) => openProspect(leadId, 'Contacts')} />}
            {crmEnabled && (active === 'CRM' || active === 'Contacts & companies' || active === 'Companies') && <CompanyDirectory companies={data?.savedLeads ?? []} contacts={data?.contacts ?? []} onDiscover={() => switchView('Prospects')} onOpenCompany={(leadId) => openProspect(leadId, 'Companies')} loading={busy} lists={lists} onAddToList={addToList} addingToListId={addingToListId} workspaceId={workspace?.id ?? data?.workspace?.id ?? null} onImportComplete={loadDashboard} />}
            {active === 'Lists' && <ListsWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} userId={account?.userId} />}
            {crmEnabled && active === 'Pipeline' && <div className="space-y-4"><ForecastPanel workspaceId={workspace?.id ?? data?.workspace?.id ?? null} currencyCode={workspace?.currency ?? data?.workspace?.currency ?? 'KES'} /><CrmWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? ''} contacts={data?.savedLeads ?? []} personContacts={data?.contacts ?? []} deals={data?.outcomes ?? []} onRefresh={loadDashboard} onDiscover={() => switchView('Prospects')} onOpenProspect={(leadId) => openProspect(leadId, 'Pipeline')} view="pipeline" initialLayout="board" loading={busy} currencyCode={workspace?.currency ?? data?.workspace?.currency ?? 'KES'} /></div>}
            {crmEnabled && active === 'Sequences' && <SequencesWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} />}
            {crmEnabled && active === 'Task queue' && <TaskQueueWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} onOpenProspect={(leadId) => openProspect(leadId, 'Task queue')} />}
            {crmEnabled && active === 'Triage' && <TriageWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} onOpenProspect={(leadId) => openProspect(leadId, 'Triage')} />}
            {crmEnabled && active === 'Support' && <SupportWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} companies={data?.savedLeads ?? []} />}
            {crmEnabled && active === 'Automations' && <CrmAutomations workspaceId={workspace?.id ?? data?.workspace?.id ?? null} />}
            {crmEnabled && active === 'Meetings' && <BookingPagesWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} />}
            {crmEnabled && active === 'Forms' && <FormsWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} />}
            {crmEnabled && active === 'Live chat' && <LiveChatInbox workspaceId={workspace?.id ?? data?.workspace?.id ?? null} />}
            {crmEnabled && active === 'Data hygiene' && <DataHygieneWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} onOpenProspect={(leadId) => openProspect(leadId, 'Data hygiene')} />}
            {active === 'Calendar' && <div className="space-y-5"><CalendarWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} tasks={data?.tasks ?? []} outcomes={data?.outcomes ?? []} contacts={data?.savedLeads ?? []} /></div>}
            {(active === 'Email' || active === 'Email integration') && <EmailIntegrationWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} onNotice={setNotice} onError={setError} />}
            {active === 'Documents' && <DocumentsWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} userId={account?.userId} role={account?.role} />}
            {active === 'Briefings' && <BriefingWorkspace workspace={workspace} onWorkspace={setWorkspace} onGenerate={generateBriefing} briefing={briefing} loading={briefingLoading} />}
            {crmEnabled && (active === 'Tasks' || active === 'Tasks & activities') && <div className="grid gap-4 xl:grid-cols-[minmax(0,1.4fr)_minmax(280px,.8fr)]"><TaskWorkspace tasks={data?.tasks ?? []} members={data?.members ?? []} userId={account?.userId} role={account?.role} onRefresh={loadDashboard} taskId={taskId} /><ActivityFeed events={data?.activity ?? []} /></div>}
            {active === 'Team' && <>{crmEnabled && <TeamProductivity tasks={data?.tasks ?? []} members={data?.members ?? []} metrics={data?.metrics ?? { openTasks: 0, completedTasks: 0, completionRate: 0, overdueTasks: 0, unassignedTasks: 0 }} onOpenTask={(task) => { setSelectedTask(task); setActive('Tasks & activities') }} />}<Team members={data?.members ?? []} invite={invite} onInviteChange={setInvite} onInvite={inviteUser} inviteBusy={inviteBusy} /></>}
            {crmEnabled && (active === 'Reports' || active === 'Reporting & analytics') && <ReportsView data={data} contacts={data?.savedLeads ?? []} outcomes={data?.outcomes ?? []} workspaceId={workspace?.id ?? data?.workspace?.id ?? null} loading={busy} currencyCode={workspace?.currency ?? data?.workspace?.currency ?? 'KES'} />}
            {active === 'Onboarding' && <div className="space-y-4">{checklist(true)}</div>}
            {active === 'Overview' && <div className="space-y-4">{checklist()}<Overview data={data} briefing={briefing} onGenerate={generateBriefing} onNavigate={switchView} onOpenProspect={(leadId) => openProspect(leadId, 'Overview')} crmEnabled={crmEnabled} focus={focus} focusLoading={focusLoading} loading={busy} /></div>}
            {active === 'Prospects' && <ProspectSearchWorkspace leads={searchResults.length ? searchResults : filteredLeads} searchSummary={searchSummary} savedIds={savedIds} savingId={savingId} onSave={saveProspect} onOpenProspect={(leadId) => openProspect(leadId, 'Prospects')} query={query} location={location} onQuery={setQuery} onLocation={setLocation} onSearch={searchPlaces} searching={searching} crmEnabled={crmEnabled} sources={sources} onSources={setSources} filters={filters} onFilters={setFilters} lists={lists} onAddToList={addToList} addingToListId={addingToListId} workspaceId={workspace?.id ?? data?.workspace?.id ?? null} onRunSavedSearch={runSavedSearch} searchHasMore={searchHasMore && searchResults.length > 0} loadingMore={loadingMore} onLoadMore={() => void searchPlaces({ page: searchPage + 1 })} />}
            {active === 'Outreach' && <Outreach tab={outreachTab} onTab={setOutreachTab} workspaceId={workspace?.id ?? data?.workspace?.id ?? null} drafts={data?.drafts ?? []} savedLeads={data?.savedLeads ?? []} leads={leads} onError={setError} onNotice={setNotice} onOpenLead={(lead) => openProspect(lead.id, 'Outreach')} onOpenDraft={setSelectedDraft} crmEnabled={crmEnabled} />}
            {accountReturn && active === 'Email integration' && <p role={accountReturn.status === 'connected' ? 'status' : 'alert'} className={`rounded-lg border px-4 py-3 text-sm ${accountReturn.status === 'connected' ? 'border-primary/30 bg-primary/5 text-primary' : 'border-destructive/30 bg-destructive/5 text-destructive'}`}>{accountReturn.status === 'connected' ? `${accountReturn.provider} account connected successfully.` : accountReturn.detail || 'Account connection could not be completed.'}</p>}
            {active === 'Marketing' && <MarketingWorkspace workspaceId={workspace?.id ?? data?.workspace?.id ?? null} returnStatus={marketingReturn} />}
            {(active === 'Settings' || active === 'Account' || active === 'Billing') && (
              <div className="space-y-5">
                <div role="tablist" aria-label="Settings sections" className="flex flex-wrap gap-1 rounded-xl border border-border bg-card p-1">
                  {([['workspace', 'Workspace', Settings], ['account', 'Account', CircleUserRound], ['billing', 'Billing', CreditCard]] as const).map(([tab, label, Icon]) => (
                    <button key={tab} type="button" role="tab" aria-selected={settingsTab === tab} onClick={() => setSettingsTab(tab)} className={`flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm transition ${settingsTab === tab ? 'bg-primary/10 font-semibold text-primary ring-1 ring-primary/15' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><Icon className="size-4" />{label}</button>
                  ))}
                </div>
                {settingsTab === 'workspace' && <div className="space-y-5">{checklist()}<WorkspaceSettings workspace={workspace} onWorkspace={setWorkspace} onNotice={setNotice} onError={setError} loading={busy} /><SuppressionManager workspaceId={workspace?.id ?? data?.workspace?.id ?? null} /></div>}
                {settingsTab === 'billing' && <BillingView workspaceId={workspace?.id ?? data?.workspace?.id ?? null} returnStatus={billingReturn} />}
                {settingsTab === 'account' && <AccountView account={account} profileForm={profileForm} onProfileChange={setProfileForm} onProfileSubmit={updateProfile} passwordForm={passwordForm} onPasswordChange={setPasswordForm} onPasswordSubmit={updatePassword} busy={accountBusy} onLogout={signOut} onAvatarChange={(avatarUrl) => setAccount((current) => current ? { ...current, avatarUrl } : current)} />}
              </div>
            )}
          </div>
        </section>
      </div>
    </main>
  )
}

function SidebarItem({ label, icon: Icon, active, onClick, badge }: { label: string; icon: typeof Zap; active: boolean; onClick: () => void; badge?: number }) { return <button key={label} onClick={onClick} aria-current={active ? 'page' : undefined} className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${active ? 'bg-primary/10 font-semibold text-primary shadow-sm ring-1 ring-primary/15' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}><span className={`flex size-8 items-center justify-center rounded-lg ${active ? 'bg-primary text-primary-foreground' : 'bg-muted/70 group-hover:bg-background'}`}><Icon className="size-4" /></span><span className="flex-1">{label}</span>{badge !== undefined && <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${active ? 'bg-primary/15 text-primary' : 'bg-muted text-muted-foreground'}`}>{badge}</span>}<ChevronRight className={`size-3.5 transition-transform ${active ? 'translate-x-0.5' : 'opacity-0 group-hover:opacity-60'}`} /></button> }

function Overview({ data, onNavigate, onOpenProspect, crmEnabled, loading }: { data: DashboardData | null; briefing: Briefing | null; onGenerate: () => void; onNavigate: (view: View) => void; onOpenProspect: (leadId: string) => void; crmEnabled: boolean; focus: { eyebrow: string; title: string; summary: string; actions: { label: string; detail: string; view: View }[] } | null; focusLoading: boolean; loading?: boolean }) {
  return <SalesDashboard data={data} onNavigate={onNavigate} onOpenProspect={onOpenProspect} crmEnabled={crmEnabled} loading={loading} currencyCode={data?.workspace?.currency ?? 'KES'} />
}
function RevealContact({ lead, workspaceId }: { lead: Lead; workspaceId?: string | null }) {
  const [contact, setContact] = useState<{ phone: string; emails: string[]; contactPerson: string | null } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!lead.contactMasked) return null
  if (contact) return <p className="mt-2 text-xs text-muted-foreground">{contact.contactPerson ? `${contact.contactPerson} · ` : ''}{contact.phone || 'No phone'}{contact.emails[0] ? ` · ${contact.emails[0]}` : ''}</p>
  return <div className="mt-2"><Button size="sm" variant="outline" disabled={busy} onClick={async () => { setBusy(true); setError(''); try { const r = await fetch('/api/prospects/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ leadId: lead.place_id ?? lead.id, ...(workspaceId ? { workspaceId } : {}) }) }); const b = await r.json(); if (!r.ok) throw new Error(b.error || 'Reveal failed.'); setContact(b.contact) } catch (e) { setError(e instanceof Error ? e.message : 'Reveal failed.') } finally { setBusy(false) } }}>{busy ? 'Revealing…' : 'Reveal contact'}</Button>{error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}</div>
}

function Prospects({ leads, searchSummary = '', savedIds, savingId, onSave, query, location, onQuery, onLocation, onSearch, searching }: { leads: Lead[]; searchSummary?: string; savedIds: Set<string>; savingId: string; onSave: (leadId: string) => void; query: string; location: string; onQuery: (v: string) => void; onLocation: (v: string) => void; onSearch: () => void; searching: boolean }) { const [page, setPage] = useState(1); useEffect(() => setPage(1), [leads]); const pageSize = 50; const totalPages = Math.ceil(leads.length / pageSize); const visibleLeads = leads.slice((page - 1) * pageSize, page * pageSize); return <div className="flex flex-col gap-6"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Business discovery</p><h2 className="mt-2 text-3xl font-semibold tracking-tight">Find businesses that need what you sell.</h2><p className="mt-2 text-sm text-muted-foreground">Search by business type and location. Save promising businesses to build your outreach pipeline.</p></div><div className="grid gap-3 rounded-2xl border border-border bg-card p-4 md:grid-cols-[1fr_1fr_auto]"><label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Business type<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="e.g. dental clinics" /></label><label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Location<input className="h-10 rounded-lg border border-border bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={location} onChange={(event) => onLocation(event.target.value)} placeholder="e.g. Lagos, Nigeria" /></label><Button className="self-end" onClick={onSearch} disabled={searching}>{searching ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Search data-icon="inline-start" />} Search places</Button></div>{searchSummary && <div className="rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm text-primary" role="status">{searchSummary}</div>}{leads.length === 0 ? <Empty title="No businesses discovered yet" description="Run a Google Places search above to start building your prospect pipeline." /> : <div className="grid gap-4 md:grid-cols-2">{visibleLeads.map((lead) => <article key={lead.id} className="rounded-2xl border border-border bg-card p-5"><div className="flex items-start justify-between gap-3"><div><h3 className="font-semibold">{lead.company}</h3><p className="mt-1 text-xs text-muted-foreground">{lead.industry || 'Business'} · {lead.location || 'Location unavailable'}</p></div><span className="rounded-full bg-accent px-2 py-1 text-xs font-medium text-primary">{savedIds.has(lead.id) ? 'Saved' : 'Discovered'}</span></div><div className="mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground"><span>{lead.phone || 'Phone unavailable'}</span>{lead.website && <a className="text-primary hover:underline" href={lead.website} target="_blank" rel="noreferrer">Website</a>}{lead.maps_url && <a className="text-primary hover:underline" href={lead.maps_url} target="_blank" rel="noreferrer">Maps</a>}</div><div className="mt-5 flex items-center justify-between gap-3 border-t border-border pt-4"><span className="text-xs text-muted-foreground">{lead.emails?.length ?? 0} emails · {lead.contact_links?.length ?? 0} links</span>{savedIds.has(lead.id) ? <span className="inline-flex items-center gap-1 text-xs font-medium text-primary"><CheckCircle2 className="size-4" /> Saved</span> : <Button size="sm" variant="outline" onClick={() => !savedIds.has(lead.id) && onSave(lead.id)} disabled={savingId === lead.id || savedIds.has(lead.id)}>{savingId === lead.id ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null} Save prospect</Button>}</div></article>)}</div>}{totalPages > 1 && <nav className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4" aria-label="Prospect result pages"><p className="text-sm text-muted-foreground">Showing {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, leads.length)} of {leads.length}</p><div className="flex items-center gap-1"><Button type="button" variant="outline" size="sm" onClick={() => setPage((current) => Math.max(1, current - 1))} disabled={page === 1}>Previous</Button>{Array.from({ length: totalPages }, (_, index) => index + 1).map((pageNumber) => <Button key={pageNumber} type="button" variant={pageNumber === page ? 'default' : 'outline'} size="sm" aria-current={pageNumber === page ? 'page' : undefined} aria-label={`Page ${pageNumber}`} onClick={() => setPage(pageNumber)}>{pageNumber}</Button>)}<Button type="button" variant="outline" size="sm" onClick={() => setPage((current) => Math.min(totalPages, current + 1))} disabled={page === totalPages}>Next</Button></div></nav>}</div> }
function ProspectSearchWorkspace({
  leads,
  searchSummary,
  savedIds,
  savingId,
  onSave,
  onOpenProspect,
  query,
  location,
  onQuery,
  onLocation,
  onSearch,
  searching,
  crmEnabled,
  sources,
  onSources,
  filters,
  onFilters,
  lists = [],
  onAddToList,
  addingToListId = '',
  workspaceId = null,
  onRunSavedSearch,
  searchHasMore = false,
  loadingMore = false,
  onLoadMore,
}: {
  leads: Lead[]
  searchSummary: string
  savedIds: Set<string>
  savingId: string
  onSave: (leadId: string) => void
  onOpenProspect: (leadId: string) => void
  query: string
  location: string
  onQuery: (value: string) => void
  onLocation: (value: string) => void
  onSearch: () => void
  searching: boolean
  crmEnabled: boolean
  sources: SearchSource[]
  onSources: (sources: SearchSource[]) => void
  filters: DatasetFilters
  onFilters: (filters: DatasetFilters) => void
  lists?: ListSummary[]
  onAddToList?: (listId: string, leadId: string) => void
  addingToListId?: string
  workspaceId?: string | null
  onRunSavedSearch?: (payload: SavedSearchPayload) => void
  searchHasMore?: boolean
  loadingMore?: boolean
  onLoadMore?: () => void
}) {
  const [page, setPage] = useState(1)
  useEffect(() => setPage(1), [leads])
  const pageSize = 24
  const pageCount = Math.ceil(leads.length / pageSize)
  const visible = leads.slice((page - 1) * pageSize, page * pageSize)
  const filtersActive = hasActiveDatasetFilter(filters)
  // Filter options come from the dataset itself (with counts), narrowed by
  // the parent selection: picking a country narrows regions, picking a
  // region narrows cities. The fetch re-runs when the parent changes.
  const [filterOptions, setFilterOptions] = useState<DatasetFilterOptions | null>(null)
  const [filterOptionsError, setFilterOptionsError] = useState('')
  const filtersRef = useRef(filters)
  filtersRef.current = filters
  // Un-narrowed options, restored instantly on Clear filters so facet
  // lists never stay stuck on the previously narrowed subset (e.g.
  // when the refetch is rate-limited or fails).
  const baseFilterOptionsRef = useRef<DatasetFilterOptions | null>(null)
  useEffect(() => {
    let cancelled = false
    const params = new URLSearchParams()
    if (filters.country) params.set('country', filters.country)
    if (filters.region) params.set('region', filters.region)
    fetch(`/api/dataset/filters?${params}`, { cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Filter options unavailable.')
        return response.json() as Promise<DatasetFilterOptions>
      })
      .then((options) => {
        if (cancelled) return
        if (!filters.country && !filters.region) baseFilterOptionsRef.current = options
        setFilterOptions(options)
        setFilterOptionsError('')
        // Drop any child selection the narrowed lists no longer offer
        // (e.g. a region the newly picked country has no rows for).
        const pruned = pruneFiltersToOptions(filtersRef.current, options)
        if (JSON.stringify(pruned) !== JSON.stringify(filtersRef.current)) onFilters(pruned)
      })
      .catch(() => {
        if (!cancelled) setFilterOptionsError('Filter options could not be loaded. Filters still work — type a value and search.')
      })
    return () => { cancelled = true }
    // Re-fetch only when the parent selection changes, not on every
    // filter change (checking a has-* box must not reload the lists).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters.country, filters.region])
  const setStringFilter = (key: 'category' | 'country' | 'region' | 'city', value: string) => {
    const next: DatasetFilters = { ...filters }
    if (value) next[key] = value
    else delete next[key]
    // Cascading resets: a new country clears region and city, a new
    // region clears city.
    if (key === 'country') { delete next.region; delete next.city }
    if (key === 'region') delete next.city
    onFilters(next)
  }
  const setHasFilter = (key: 'hasEmail' | 'hasWebsite' | 'hasSocial' | 'hasContactPerson', checked: boolean) => {
    const next: DatasetFilters = { ...filters }
    if (checked) next[key] = true
    else delete next[key]
    onFilters(next)
  }
  const selectClassName = 'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring'
  // No prospect counts in filter labels (Wilson, 16 Dec 2026).
  const optionLabel = (option: { value: string; count: number }) => option.value
  return <div className="space-y-6">
    <header className="rounded-3xl bg-gradient-to-r from-orange-800 via-orange-700 to-amber-700 p-6 text-white shadow-lg shadow-orange-900/10 sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.16em] text-blue-100">Discover and qualify</p>
      <h2 className="mt-2 text-3xl font-semibold tracking-tight">Prospecting</h2>
      <p className="mt-2 max-w-2xl text-sm text-blue-100">Search for businesses, open their full records, and add qualified prospects to your CRM.</p>
    </header>
    <div className="grid gap-3 rounded-2xl border border-blue-100 bg-gradient-to-br from-blue-50 to-orange-50 p-4 md:grid-cols-[1fr_1fr_auto] dark:border-border dark:from-card dark:to-orange-950/30">
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Business type<input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={query} onChange={(event) => onQuery(event.target.value)} placeholder="e.g. dental clinics" /></label>
      <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Location<input className="h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring" value={location} onChange={(event) => onLocation(event.target.value)} placeholder="e.g. Nairobi, Kenya" /></label>
      <Button className="self-end bg-orange-700 text-white hover:bg-orange-800" onClick={onSearch} disabled={searching}>{searching ? <Loader2 className="animate-spin" data-icon="inline-start" /> : <Search data-icon="inline-start" />}Search prospects</Button>
    </div>
    {filtersActive && <p role="note" className="text-xs text-muted-foreground">Filters apply to the East Africa dataset.</p>}
    <div className="rounded-2xl border border-border bg-card p-4" aria-label="Dataset filters">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Filter the East Africa dataset</h3>
        <Button size="sm" variant="outline" onClick={() => { if (baseFilterOptionsRef.current) setFilterOptions(baseFilterOptionsRef.current); onFilters({}) }} disabled={!filtersActive}>Clear filters</Button>
      </div>
      <div className="mt-3 grid gap-3 md:grid-cols-2 lg:grid-cols-4">
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Category
          <select aria-label="Category" className={selectClassName} value={filters.category ?? ''} onChange={(event) => setStringFilter('category', event.target.value)}>
            <option value="">All categories</option>
            {filterOptions?.categories.map((option) => <option key={option.value} value={option.value}>{optionLabel(option)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Country
          <select aria-label="Country" className={selectClassName} value={filters.country ?? ''} onChange={(event) => setStringFilter('country', event.target.value)}>
            <option value="">All countries</option>
            {filterOptions?.countries.map((option) => <option key={option.value} value={option.value}>{optionLabel(option)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">Region
          <select aria-label="Region" className={selectClassName} value={filters.region ?? ''} onChange={(event) => setStringFilter('region', event.target.value)} disabled={!filters.country}>
            <option value="">{filters.country ? 'All regions' : 'Pick a country first'}</option>
            {filterOptions?.regions.map((option) => <option key={option.value} value={option.value}>{optionLabel(option)}</option>)}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-xs font-medium text-muted-foreground">City
          <select aria-label="City" className={selectClassName} value={filters.city ?? ''} onChange={(event) => setStringFilter('city', event.target.value)} disabled={!filters.region}>
            <option value="">{filters.region ? 'All cities' : 'Pick a region first'}</option>
            {filterOptions?.cities.map((option) => <option key={option.value} value={option.value}>{optionLabel(option)}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={filters.hasEmail === true} onChange={(event) => setHasFilter('hasEmail', event.target.checked)} />Has an email</label>
      </div>
      <div className="mt-4 border-t border-border pt-3">
        <p className="text-xs font-semibold">Size signals (from public listings)</p>
        <p className="mt-1 text-xs text-muted-foreground">These come from what each business published — a website, a social profile, or a named contact person — not from verified headcount or revenue.</p>
        <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={filters.hasWebsite === true} onChange={(event) => setHasFilter('hasWebsite', event.target.checked)} />Has a website</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={filters.hasSocial === true} onChange={(event) => setHasFilter('hasSocial', event.target.checked)} />Has social media</label>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" className="size-4 accent-primary" checked={filters.hasContactPerson === true} onChange={(event) => setHasFilter('hasContactPerson', event.target.checked)} />Has a named contact person</label>
        </div>
      </div>
      {filterOptionsError && <p role="alert" className="mt-3 text-xs text-muted-foreground">{filterOptionsError}</p>}
    </div>
    <div className="flex flex-wrap items-center gap-2" aria-label="Search sources">
      <span className="text-xs font-medium text-muted-foreground">Sources:</span>
      {(['all', 'east_africa_dataset', 'directory', 'google'] as const).map((option) => {
        const selected = option === 'all' ? sources.length === 3 : sources.includes(option)
        return <button key={option} type="button" aria-pressed={selected} onClick={() => {
          if (option === 'all') {
            onSources(['east_africa_dataset', 'directory', 'google'])
          } else {
            const next = sources.includes(option) ? sources.filter((source) => source !== option) : [...sources, option]
            onSources(next.length ? next : ['east_africa_dataset', 'directory', 'google'])
          }
        }} className={`rounded-full border px-3 py-1 text-xs font-medium transition ${selected ? 'border-orange-700 bg-orange-700 text-white' : 'border-border bg-card text-muted-foreground hover:text-foreground'}`}>{option === 'all' ? 'All sources' : SEARCH_SOURCE_LABELS[option]}</button>
      })}
    </div>
    {onRunSavedSearch && <SavedSearches workspaceId={workspaceId} query={query} location={location} filters={filters} onRun={onRunSavedSearch} />}
    {searchSummary && <p role="status" className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-100">{searchSummary}</p>}
    {leads.length === 0 ? <Empty title="No prospects to show yet" description="Search for a business type and location to start discovering companies." /> : <>
      <div className="flex items-center justify-between"><h3 className="font-semibold">Prospect results</h3><span className="text-xs text-muted-foreground">{leads.length} businesses</span></div>
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {visible.map((lead, index) => {
          const saved = savedIds.has(lead.id) || Boolean(lead.place_id && savedIds.has(lead.place_id))
          const isDatasetResult = (lead.place_id ?? lead.id).startsWith('east-africa:')
          const tones = ['from-sky-50 to-white border-sky-100 dark:from-sky-950/30 dark:to-card dark:border-sky-950', 'from-orange-50 to-white border-orange-100 dark:from-orange-950/30 dark:to-card dark:border-orange-950', 'from-emerald-50 to-white border-emerald-100 dark:from-emerald-950/30 dark:to-card dark:border-emerald-950']
          return <article key={lead.id} className={`rounded-2xl border bg-gradient-to-br p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md dark:from-card dark:to-card dark:border-border ${tones[index % tones.length]}`}>
            <div className="flex items-start justify-between gap-3"><div className="min-w-0"><h3 className="truncate font-semibold">{lead.company}</h3><p className="mt-1 text-xs text-muted-foreground">{lead.industry || 'Business'}{lead.location ? ` · ${lead.location}` : ''}</p></div>            <span className={`shrink-0 rounded-full px-2.5 py-1 text-[10px] font-semibold ${saved ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200' : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200'}`}>{saved ? crmEnabled ? 'In CRM' : 'Saved' : 'New'}</span></div>
            {isDatasetResult && <p className="mt-3 text-xs text-muted-foreground">{lead.contactMasked ? (lead.hasContactPerson ? 'Named contact on file — reveal to view' : 'No named contact on file') : lead.contactPerson ? <>Contact: <span className="font-medium text-foreground">{lead.contactPerson}</span></> : 'No named contact on file'}</p>}<RevealContact lead={lead} workspaceId={workspaceId} />
            <div className="mt-4 flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">{lead.phone && <a href={`tel:${lead.phone}`} className="hover:text-foreground">{lead.phone}</a>}{lead.website && <a href={lead.website} target="_blank" rel="noreferrer" className="text-primary hover:underline">Website</a>}{lead.maps_url && <a href={lead.maps_url} target="_blank" rel="noreferrer" className="text-primary hover:underline">Map</a>}</div>
            {lead.contactMasked ? <p className="mt-2 text-xs text-muted-foreground">{lead.hasEmail ? 'Email on file — reveal to view' : 'No email listed'}</p> : lead.emails?.length ? <p className="mt-2 truncate text-xs text-muted-foreground">{lead.emails[0]}{isPlaceholderEmail(lead.emails[0]) ? <span className="ml-2 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-950 dark:text-amber-200">Needs verification</span> : null}</p> : <p className="mt-2 text-xs text-muted-foreground">No email listed</p>}
            <div className="mt-5 flex gap-2 border-t border-border/70 pt-4">
              <Button size="sm" variant="outline" className="flex-1 border-blue-200 text-blue-800 hover:bg-blue-50 dark:border-blue-900 dark:text-blue-200 dark:hover:bg-blue-950" onClick={() => onOpenProspect(lead.id)}>Open prospect</Button>
              {saved ? crmEnabled ? <Button size="sm" variant="outline" className="border-emerald-200 text-emerald-800 hover:bg-emerald-50 dark:border-emerald-900 dark:text-emerald-200" onClick={() => onOpenProspect(lead.id)}>Manage in CRM</Button> : null : <Button size="sm" className="bg-orange-700 text-white hover:bg-orange-800" disabled={savingId === lead.id} onClick={() => onSave(lead.id)}>{savingId === lead.id ? <Loader2 className="animate-spin" /> : crmEnabled ? 'Add to CRM' : 'Save for outreach'}</Button>}
            </div>
            {saved && onAddToList && <div className="mt-3 flex justify-end"><ListPicker lists={lists} onAdd={(listId) => onAddToList(listId, lead.id)} busy={addingToListId === lead.id} /></div>}
          </article>
        })}
      </div>
      {pageCount > 1 && <div className="flex items-center justify-between border-t border-border pt-4"><p className="text-xs text-muted-foreground">Page {page} of {pageCount}</p><div className="flex gap-2"><Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((current) => current - 1)}>Previous</Button><Button variant="outline" size="sm" disabled={page === pageCount} onClick={() => setPage((current) => current + 1)}>Next</Button></div></div>}
      <div className="flex flex-wrap items-center justify-center gap-3 border-t border-border pt-4">{searchHasMore && onLoadMore ? <Button variant="outline" onClick={onLoadMore} disabled={loadingMore}>{loadingMore ? <Loader2 className="animate-spin" data-icon="inline-start" /> : null}{loadingMore ? 'Loading more…' : 'Load more businesses'}</Button> : <p className="text-xs text-muted-foreground">End of loaded results. Refine the search to find a narrower set.</p>}</div>
    </>}
  </div>
}
function Outreach({ tab, onTab, workspaceId, drafts, savedLeads, leads, onError, onNotice, onOpenLead, onOpenDraft, crmEnabled }: {
  tab: 'overview' | 'campaigns'
  onTab: (tab: 'overview' | 'campaigns') => void
  workspaceId: string | null
  drafts: DashboardData['drafts']
  savedLeads: DashboardData['savedLeads']
  leads: Lead[]
  onError: (message: string) => void
  onNotice: (message: string) => void
  onOpenLead: (lead: Lead) => void
  onOpenDraft: (draft: DashboardData['drafts'][number]) => void
  crmEnabled: boolean
}) {
  const saved = savedLeads.map((row) => ({
    row,
    lead: leads.find((lead) => lead.id === row.lead_id) ?? {
      id: row.lead_id, place_id: row.place_id, company: row.company ?? 'Saved business',
      industry: row.industry ?? null, location: row.location ?? null, rating: row.rating ?? null,
      website: row.website ?? null, phone: row.phone ?? null, emails: row.emails ?? [],
      contact_links: row.contact_links ?? [], maps_url: row.maps_url ?? null,
    },
  }))
  return <div className="flex flex-col gap-6">
    <div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Outreach control</p><h2 className="mt-2 text-3xl font-semibold">Turn saved prospects into customer conversations.</h2><p className="mt-2 text-sm text-muted-foreground">Review drafts and run campaigns from the same outreach workspace.</p></div>
    <div className="flex gap-2 border-b border-border">
      <Button variant={tab === 'overview' ? 'default' : 'ghost'} size="sm" onClick={() => onTab('overview')}>Drafts & prospects</Button>
      <Button variant={tab === 'campaigns' ? 'default' : 'ghost'} size="sm" onClick={() => onTab('campaigns')}>Campaigns</Button>
    </div>
    {tab === 'campaigns'
      ? <CampaignWorkspace workspaceId={workspaceId} onError={onError} onNotice={onNotice} />
      : <div className="flex flex-col gap-8">
        <section><div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-semibold">Saved prospects</h3><span className="text-sm text-muted-foreground">{saved.length} ready</span></div>{saved.length === 0 ? <Empty title="No saved prospects yet" description="Save promising businesses from Prospects to start your outreach workflow." /> : <div className="flex flex-col gap-3">{saved.map(({ row, lead }) => <div key={row.id} className="flex items-center justify-between gap-4 rounded-2xl border border-border bg-card p-5"><div className="min-w-0"><p className="font-medium">{lead.company}</p><p className="mt-1 text-sm text-muted-foreground">{lead.industry || 'Business'} · {lead.location || 'Location unavailable'}</p><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">{lead.phone ? <a href={`tel:${lead.phone}`} className="hover:text-foreground">{lead.phone}</a> : null}{lead.emails?.length ? lead.emails.map((email) => <a key={email} href={`mailto:${email}`} className="hover:text-foreground">{email}</a>) : <span>No email listed</span>}{lead.website ? <a href={lead.website} target="_blank" rel="noreferrer" className="truncate hover:text-foreground">{lead.website}</a> : <span>No website listed</span>}</div>{crmEnabled && <p className="mt-2 text-xs uppercase tracking-wide text-primary">{row.status}</p>}</div><Button variant="outline" size="sm" onClick={() => onOpenLead(lead)}>Open prospect</Button></div>)}</div>}</section>
        <section><div className="mb-3 flex items-center justify-between"><h3 className="text-lg font-semibold">Drafts to review</h3><span className="text-sm text-muted-foreground">{drafts.length}</span></div>{drafts.length === 0 ? <Empty title="No outreach drafts yet" description="Open a saved prospect and generate a personalized email draft." /> : <div className="flex flex-col gap-3">{drafts.map((draft) => <div key={draft.id} className="flex items-center justify-between rounded-2xl border border-border bg-card p-5"><div><p className="font-medium">{draft.subject}</p><p className="mt-1 text-xs text-muted-foreground">{draft.status} · Updated {new Date(draft.updated_at).toLocaleDateString()}</p></div><Button variant="outline" size="sm" onClick={() => onOpenDraft(draft)}>View draft</Button></div>)}</div>}</section>
      </div>}
  </div>
}
function Tasks({ tasks, onOpenTask }: { tasks: DashboardData['tasks']; onOpenTask: (task: DashboardData['tasks'][number]) => void }) { return <div className="flex flex-col gap-6"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Execution queue</p><h2 className="mt-2 text-3xl font-semibold">Keep the next action visible.</h2><p className="mt-2 text-sm text-muted-foreground">Tasks are assigned and tracked across your team.</p></div>{tasks.length === 0 ? <Empty title="No tasks assigned" description="Create follow-ups from saved prospects to build the team queue." /> : <div className="flex flex-col gap-3">{tasks.map((task) => <div key={task.id} className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5"><CheckCircle2 className={task.status === 'done' ? 'text-primary' : 'text-muted-foreground'} /><div className="min-w-0 flex-1"><p className="font-medium">{task.title}</p><p className="mt-1 text-xs text-muted-foreground">{task.priority} priority · {task.due_at ? new Date(task.due_at).toLocaleDateString() : 'No due date'}</p></div><><span className="text-xs text-muted-foreground">{task.status}</span><Button variant="outline" size="sm" onClick={() => onOpenTask(task)}>View details</Button></></div>)}</div>}</div> }
function Team({ members, invite, onInviteChange, onInvite, inviteBusy }: { members: DashboardData['members']; invite: { displayName: string; email: string; password: string; role: string }; onInviteChange: (value: { displayName: string; email: string; password: string; role: string }) => void; onInvite: (event: FormEvent) => void; inviteBusy: boolean }) { return <div className="flex flex-col gap-6"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Team workspace</p><h2 className="mt-2 text-3xl font-semibold">Roles, owners, and accountability.</h2><p className="mt-2 text-sm text-muted-foreground">Manage roles, ownership, and accountability across the team.</p></div><form onSubmit={onInvite} className="grid gap-3 rounded-2xl border border-border bg-card p-5 md:grid-cols-4"><input required className="h-10 rounded-lg border border-border bg-background px-3 text-sm" placeholder="Full name" value={invite.displayName} onChange={(e) => onInviteChange({ ...invite, displayName: e.target.value })} /><input required type="email" className="h-10 rounded-lg border border-border bg-background px-3 text-sm" placeholder="Email" value={invite.email} onChange={(e) => onInviteChange({ ...invite, email: e.target.value })} /><input required type="password" minLength={12} className="h-10 rounded-lg border border-border bg-background px-3 text-sm" placeholder="Temporary password" value={invite.password} onChange={(e) => onInviteChange({ ...invite, password: e.target.value })} /><div className="flex gap-2"><select className="h-10 min-w-0 flex-1 rounded-lg border border-border bg-background px-3 text-sm" value={invite.role} onChange={(e) => onInviteChange({ ...invite, role: e.target.value })}><option value="sdr">SDR</option><option value="manager">Manager</option><option value="admin">Admin</option></select><Button type="submit" disabled={inviteBusy}>{inviteBusy ? 'Inviting…' : 'Invite'}</Button></div></form>{members.length === 0 ? <Empty title="No team members yet" description="Invite your admin, manager, and SDR teammates to make ownership visible." /> : <div className="grid gap-3 md:grid-cols-2">{members.map((member) => <div key={member.user_id} className="flex items-center gap-4 rounded-2xl border border-border bg-card p-5">{member.avatar_url ? <img src={member.avatar_url} alt="" className="size-9 shrink-0 rounded-full object-cover" /> : <CircleUserRound className="size-9 rounded-full bg-accent p-2 text-primary" />}<div><p className="font-medium">{member.display_name || 'Team member'}</p><p className="mt-1 text-xs uppercase tracking-wide text-muted-foreground">{member.role}</p></div></div>)}</div>}</div> }
function AccountView({ account, profileForm, onProfileChange, onProfileSubmit, passwordForm, onPasswordChange, onPasswordSubmit, busy, onLogout, onAvatarChange }: { account: { email: string; displayName: string; role: string; userId: string; avatarUrl?: string | null } | null; onAvatarChange: (avatarUrl: string) => void; profileForm: { displayName: string; email: string }; onProfileChange: (value: { displayName: string; email: string }) => void; onProfileSubmit: (event: FormEvent) => void; passwordForm: { current: string; password: string; confirm: string }; onPasswordChange: (value: { current: string; password: string; confirm: string }) => void; onPasswordSubmit: (event: FormEvent) => void; busy: boolean; onLogout: () => void }) { return <div className="flex flex-col gap-6"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Account</p><h2 className="mt-2 text-3xl font-semibold">Your account</h2><p className="mt-2 text-sm text-muted-foreground">Display name and email changes are approved by the admin team — send a request below.</p></div><div className="grid gap-5 xl:grid-cols-2"><form onSubmit={onProfileSubmit} className="rounded-2xl border border-border bg-card p-6"><h3 className="font-semibold">Profile information</h3><div className="mt-5 flex flex-col gap-4"><label className="flex flex-col gap-1 text-sm">Display name<input required className="h-10 rounded-lg border border-border bg-background px-3" value={profileForm.displayName} onChange={(e) => onProfileChange({ ...profileForm, displayName: e.target.value })} /></label><label className="flex flex-col gap-1 text-sm">Email address<input required type="email" className="h-10 rounded-lg border border-border bg-background px-3" value={profileForm.email} onChange={(e) => onProfileChange({ ...profileForm, email: e.target.value })} /></label><p className="text-xs text-muted-foreground">Your current name and email stay active until an admin approves the change.</p><Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Request change'}</Button></div></form><form onSubmit={onPasswordSubmit} className="rounded-2xl border border-border bg-card p-6"><h3 className="font-semibold">Change password</h3><div className="mt-5 flex flex-col gap-4"><label className="flex flex-col gap-1 text-sm">Current password<input required type="password" className="h-10 rounded-lg border border-border bg-background px-3" value={passwordForm.current} onChange={(e) => onPasswordChange({ ...passwordForm, current: e.target.value })} /></label><label className="flex flex-col gap-1 text-sm">New password<input required minLength={12} type="password" className="h-10 rounded-lg border border-border bg-background px-3" value={passwordForm.password} onChange={(e) => onPasswordChange({ ...passwordForm, password: e.target.value })} /></label><label className="flex flex-col gap-1 text-sm">Confirm password<input required minLength={12} type="password" className="h-10 rounded-lg border border-border bg-background px-3" value={passwordForm.confirm} onChange={(e) => onPasswordChange({ ...passwordForm, confirm: e.target.value })} /></label><p className="text-xs text-muted-foreground">Use at least 12 characters. Your current session remains active.</p><Button type="submit" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</Button></div></form></div><MfaSettings /><section className="max-w-xl rounded-2xl border border-border bg-card p-6"><div className="flex items-center gap-4"><div className="flex size-14 shrink-0 items-center justify-center overflow-hidden rounded-full bg-primary text-primary-foreground">{account?.avatarUrl ? <img src={account.avatarUrl} alt="Your profile picture" className="size-full object-cover" /> : <CircleUserRound />}</div><div><p className="font-semibold">{account?.displayName || 'Account holder'}</p><p className="text-sm text-muted-foreground">{account?.email || 'Loading account��'} · {account?.role || 'member'}</p></div></div><label className="mt-6 flex flex-col gap-1 text-sm">Profile picture<input type="file" accept="image/*" className="text-sm" onChange={async (e) => { const file = e.target.files?.[0]; if (!file) return; const form = new FormData(); form.append('file', file); const response = await fetch('/api/account/avatar', { method: 'POST', body: form }); const body = await response.json().catch(() => ({})); if (response.ok && body.avatarUrl) { onAvatarChange(body.avatarUrl); alert('Profile picture updated.') } else alert(body.error ?? 'Upload failed.') }} /></label><Button variant="outline" className="mt-6" onClick={onLogout}><LogOut data-icon="inline-start" />Log out</Button></section></div> }
function SettingsView({ account }: { account: { email: string; displayName: string; role: string; userId: string; avatarUrl?: string | null } | null }) { return <div className="flex flex-col gap-6"><div><p className="font-mono text-xs uppercase tracking-[0.2em] text-primary">Settings</p><h2 className="mt-2 text-3xl font-semibold">Workspace settings</h2><p className="mt-2 text-sm text-muted-foreground">Review the settings that affect your current account and workspace access.</p></div><div className="grid gap-5 xl:grid-cols-2"><section className="rounded-2xl border border-border bg-card p-6"><h3 className="font-semibold">Current account</h3><dl className="mt-5 flex flex-col gap-4 text-sm"><div className="flex justify-between gap-4 border-b border-border pb-3"><dt className="text-muted-foreground">Email</dt><dd className="font-medium">{account?.email || 'Loading…'}</dd></div><div className="flex justify-between gap-4 border-b border-border pb-3"><dt className="text-muted-foreground">Role</dt><dd className="font-medium capitalize">{account?.role || 'Loading…'}</dd></div><div className="flex justify-between gap-4"><dt className="text-muted-foreground">Account ID</dt><dd className="font-mono text-xs">{account?.userId ? maskedAccountNumber(account.userId) : 'Loading…'}</dd></div></dl></section><section className="rounded-2xl border border-border bg-card p-6"><h3 className="font-semibold">Session controls</h3><div className="mt-5 flex flex-col gap-4 text-sm"><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 size-4 text-primary" /><div><p className="font-medium">Automatic inactivity sign-out</p><p className="mt-1 text-muted-foreground">Your session ends after 10 minutes without activity.</p></div></div><div className="flex items-start gap-3"><CheckCircle2 className="mt-0.5 size-4 text-primary" /><div><p className="font-medium">Role-based access</p><p className="mt-1 text-muted-foreground">Your current role controls the workspace areas and actions available to you.</p></div></div></div></section></div></div> }
function Empty({ title, description }: { title: string; description: string }) { return <div className="rounded-2xl border border-dashed border-border bg-card p-10 text-center"><p className="font-medium">{title}</p><p className="mx-auto mt-2 max-w-md text-sm leading-6 text-muted-foreground">{description}</p></div> }
