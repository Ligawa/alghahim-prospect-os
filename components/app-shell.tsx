'use client'

import { useEffect, useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  BriefcaseBusiness, CalendarClock, ChevronRight, CircleUserRound, ClipboardCheck,
  FileText, LayoutDashboard, ListChecks, Mail, Megaphone, Menu, MessageCircle, Settings,
  Target, Users, Workflow, X,
} from 'lucide-react'
import { CrmSidebar, type CrmView } from '@/components/crm-sidebar'
import { SidebarBrand } from '@/components/sidebar-brand'
import { ThemeToggle } from '@/components/theme-toggle'
import { LanguageSelector } from '@/components/language-selector'
import { useTranslations } from 'next-intl'
import { NAV_MESSAGE_KEYS } from '@/lib/i18n'
import { isCrmReturnView, normalizeReturnView, returnHrefForView } from '@/lib/shell-navigation'

type NavItem = { label: string; icon: typeof Target; href?: string }

const NAV: Record<string, NavItem> = {
  Overview: { label: 'Overview', icon: LayoutDashboard },
  Prospects: { label: 'Prospects', icon: Users },
  Lists: { label: 'Lists', icon: ListChecks },
  Outreach: { label: 'Outreach', icon: Mail },
  WhatsApp: { label: 'WhatsApp', icon: MessageCircle, href: '/whatsapp' },
  Contacts: { label: 'Contacts', icon: BriefcaseBusiness },
  Companies: { label: 'Companies', icon: BriefcaseBusiness },
  Pipeline: { label: 'Pipeline', icon: Target },
  Briefings: { label: 'Briefings', icon: CalendarClock },
  'Reporting & analytics': { label: 'Reporting & analytics', icon: Target },
  Marketing: { label: 'Marketing', icon: Megaphone },
  Support: { label: 'Support', icon: Workflow },
  Automations: { label: 'Automations', icon: Workflow },
  Meetings: { label: 'Meetings', icon: CalendarClock },
  Forms: { label: 'Forms', icon: FileText },
  'Tasks & activities': { label: 'Tasks & activities', icon: ClipboardCheck },
  Calendar: { label: 'Calendar', icon: CalendarClock },
  'Email integration': { label: 'Email integration', icon: Mail },
  Documents: { label: 'Documents', icon: FileText },
  Team: { label: 'Team', icon: CircleUserRound },
}

function navItems(...labels: string[]): NavItem[] {
  return labels.flatMap((label) => (NAV[label] ? [NAV[label]] : []))
}

/**
 * The main app shell (sidebar + header) for standalone detail pages.
 * Wilson, 11 Dec 2026: opening an individual prospect dropped the
 * sidebar entirely. Detail pages now keep the same sidebar as the
 * shell — CRM sidebar when the user came from a CRM view, prospecting
 * sidebar otherwise — with the source view highlighted, a mobile
 * drawer, and links that reopen the shell on the chosen view.
 */
export function AppShell({
  activeView,
  crmEnabled = true,
  title,
  children,
}: {
  activeView: string
  crmEnabled?: boolean
  title: string
  children: ReactNode
}) {
  const router = useRouter()
  const tNav = useTranslations('nav')
  const tCommon = useTranslations('common')
  const navLabel = (label: string) => (NAV_MESSAGE_KEYS[label] ? tNav(NAV_MESSAGE_KEYS[label] as never) : label)
  const [mobileOpen, setMobileOpen] = useState(false)
  const [accountId, setAccountId] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    import('@/lib/supabase/client')
      .then(({ createClient }) => createClient().auth.getUser())
      .then(({ data }) => { if (active) setAccountId(data.user?.id ?? null) })
      .catch(() => { if (active) setAccountId(null) })
    return () => { active = false }
  }, [])
  const active = activeView === 'WhatsApp' ? 'WhatsApp' : normalizeReturnView(activeView)
  const inCrm = crmEnabled && active !== 'WhatsApp' && isCrmReturnView(active)

  const navGroups = [
    { title: 'Sell', items: [...navItems('Overview', 'Prospects', 'Lists', 'Outreach', 'WhatsApp'), ...(crmEnabled ? navItems('Contacts', 'Companies', 'Pipeline') : [])] },
    { title: 'Understand', items: [...navItems('Briefings'), ...(crmEnabled ? navItems('Reporting & analytics') : [])] },
    { title: 'Grow', items: navItems('Marketing') },
    { title: 'Manage', items: [...(crmEnabled ? navItems('Support', 'Automations', 'Meetings', 'Forms', 'Tasks & activities') : []), ...navItems('Calendar', 'Email integration', 'Documents', 'Team')] },
  ]

  const go = (view: string) => {
    setMobileOpen(false)
    router.push(returnHrefForView(view))
  }

  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="flex min-h-screen">
        <aside className={`fixed inset-y-0 left-0 z-20 flex h-screen max-h-screen w-64 flex-col overflow-hidden border-r border-border bg-card transition-transform lg:sticky lg:top-0 lg:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
          <div className="flex items-center justify-between border-b border-border px-5 py-5">
            <Link href="/" aria-label={tCommon('home')}><SidebarBrand accountId={accountId} /></Link>
            <button className="rounded-lg p-2 hover:bg-muted lg:hidden" onClick={() => setMobileOpen(false)} aria-label={tCommon('closeNavigation')}><X className="size-4" /></button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col p-3">
            {inCrm ? (
              <CrmSidebar
                active={active as CrmView}
                onNavigate={(view: CrmView) => go(view)}
                onBackToProspecting={() => go('Prospects')}
              />
            ) : (
              <nav className="min-h-0 flex-1 overflow-y-auto" aria-label={tCommon('mainNavigation')}>
                {navGroups.map((group) => (
                  <section key={group.title} className="mb-4">
                    <p className="mb-2 px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{navLabel(group.title)}</p>
                    <div className="flex flex-col gap-0.5">
                      {group.items.map(({ label, icon: Icon, href }) => {
                        const isActive = active === label
                        return (
                          <Link
                            key={label}
                            href={href ?? returnHrefForView(label)}
                            aria-current={isActive ? 'page' : undefined}
                            onClick={() => setMobileOpen(false)}
                            className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${isActive ? 'bg-primary/10 font-semibold text-primary shadow-sm ring-1 ring-primary/15' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}
                          >
                            <span className={`flex size-8 items-center justify-center rounded-lg ${isActive ? 'bg-primary text-primary-foreground' : 'bg-muted/70 group-hover:bg-background'}`}><Icon className="size-4" /></span>
                            <span className="flex-1">{navLabel(label)}</span>
                            <ChevronRight className={`size-3.5 transition-transform ${isActive ? 'translate-x-0.5' : 'opacity-0 group-hover:opacity-60'}`} />
                          </Link>
                        )
                      })}
                    </div>
                  </section>
                ))}
              </nav>
            )}
            <div className="mt-3 border-t border-border pt-3">
              <Link href="/?view=Settings" onClick={() => setMobileOpen(false)} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
                <Settings className="size-4" />{tCommon('settings')}
              </Link>
            </div>
          </div>
        </aside>

        {mobileOpen && <button className="fixed inset-0 z-10 bg-foreground/20 lg:hidden" onClick={() => setMobileOpen(false)} aria-label={tCommon('closeNavigation')} />}
        <section className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-border bg-background/95 px-5 py-3 backdrop-blur lg:px-8">
            <div className="flex items-center gap-3">
              <button className="rounded-lg p-2 hover:bg-muted lg:hidden" onClick={() => setMobileOpen(true)} aria-label={tCommon('openNavigation')}><Menu className="size-5" /></button>
              <div>
                <p className="text-xs text-muted-foreground">Prospect OS</p>
                <h1 className="text-lg font-semibold tracking-tight">{title}</h1>
              </div>
            </div>
            <div className="flex items-center gap-3"><LanguageSelector /><ThemeToggle /></div>
          </header>
          {children}
        </section>
      </div>
    </main>
  )
}
