'use client'
import Link from 'next/link'
import { useTranslations } from 'next-intl'
import { NAV_MESSAGE_KEYS } from '@/lib/i18n'
import { ArrowLeft, BriefcaseBusiness, CalendarClock, ClipboardCheck, CopyCheck, FileText, Inbox, LayoutDashboard, LifeBuoy, ListChecks, Mail, MessageCircle, MessageSquare, Target, Users, Workflow } from 'lucide-react'

export type CrmView = 'Contacts' | 'Companies' | 'Pipeline' | 'Sequences' | 'Task queue' | 'Triage' | 'Reporting & analytics' | 'Tasks & activities' | 'Support' | 'Automations' | 'Meetings' | 'Forms' | 'Live chat' | 'Data hygiene'

const CRM_ITEMS: { label: CrmView | 'WhatsApp'; icon: typeof Target; group: string; href?: string }[] = [
  { label: 'Contacts', icon: Users, group: 'CRM' },
  { label: 'Companies', icon: BriefcaseBusiness, group: 'CRM' },
  { label: 'Pipeline', icon: Target, group: 'CRM' },
  { label: 'Sequences', icon: Mail, group: 'Engage' },
  { label: 'Task queue', icon: ListChecks, group: 'Engage' },
  { label: 'Triage', icon: Inbox, group: 'Engage' },
  { label: 'Reporting & analytics', icon: LayoutDashboard, group: 'Manage' },
  { label: 'Tasks & activities', icon: ClipboardCheck, group: 'Manage' },
  { label: 'Support', icon: LifeBuoy, group: 'Manage' },
  { label: 'Meetings', icon: CalendarClock, group: 'Engage' },
  { label: 'Forms', icon: FileText, group: 'Engage' },
  { label: 'Live chat', icon: MessageSquare, group: 'Engage' },
  { label: 'WhatsApp', icon: MessageCircle, group: 'Engage', href: '/whatsapp' },
  { label: 'Automations', icon: Workflow, group: 'Manage' },
  { label: 'Data hygiene', icon: CopyCheck, group: 'Manage' },
]

/**
 * The CRM has its own sidebar (Wilson, 11 Dec 2026): when the user is in
 * the CRM, the sidebar shows only CRM navigation plus a clear way back to
 * the prospecting side. The prospecting nav (Overview / Prospects / Lists /
 * Outreach) is the other sidebar; switching between them is one click.
 */
export function CrmSidebar({ active, onNavigate, onBackToProspecting }: { active: string; onNavigate: (view: CrmView) => void; onBackToProspecting: () => void }) {
  const tNav = useTranslations('nav')
  const navLabel = (label: string) => (NAV_MESSAGE_KEYS[label] ? tNav(NAV_MESSAGE_KEYS[label] as never) : label)
  const groups = ['CRM', 'Engage', 'Manage']
  return (
    <nav className="min-h-0 flex-1 overflow-y-auto">
      <button onClick={onBackToProspecting} className="mb-3 flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
        <span className="flex size-8 items-center justify-center rounded-lg bg-muted/70"><ArrowLeft className="size-4" /></span>
        <span className="flex-1">{tNav('backToProspecting')}</span>
      </button>
      {groups.map((group) => (
        <section key={group} className="mb-4">
          <p className="mb-2 px-3 pt-2 text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">{navLabel(group)}</p>
          <div className="flex flex-col gap-0.5">
            {CRM_ITEMS.filter((item) => item.group === group).map(({ label, icon: Icon, href }) => href ? (
              <Link key={label} href={href} aria-current={active === label ? 'page' : undefined} className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${active === label ? 'bg-primary/10 font-semibold text-primary shadow-sm ring-1 ring-primary/15' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                <span className={`flex size-8 items-center justify-center rounded-lg ${active === label ? 'bg-primary text-primary-foreground' : 'bg-muted/70 group-hover:bg-background'}`}><Icon className="size-4" /></span>
                <span className="flex-1">{navLabel(label)}</span>
              </Link>
            ) : (
              <button key={label} onClick={() => onNavigate(label as CrmView)} aria-current={active === label ? 'page' : undefined} className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${active === label ? 'bg-primary/10 font-semibold text-primary shadow-sm ring-1 ring-primary/15' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                <span className={`flex size-8 items-center justify-center rounded-lg ${active === label ? 'bg-primary text-primary-foreground' : 'bg-muted/70 group-hover:bg-background'}`}><Icon className="size-4" /></span>
                <span className="flex-1">{navLabel(label)}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </nav>
  )
}
