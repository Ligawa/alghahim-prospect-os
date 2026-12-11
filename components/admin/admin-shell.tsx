'use client'

import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useEffect, useState, type ReactNode } from 'react'
import { ThemeToggle } from '@/components/theme-toggle'
import { ArrowLeft, BarChart3, Building2, CreditCard, FolderOpen, Inbox, LayoutDashboard, ScrollText, Settings, ShieldCheck, UserCog, Users, PanelLeftClose, PanelLeftOpen } from 'lucide-react'

const NAV = [
  { group: 'Platform', items: [
    { href: '/admin', label: 'Overview', icon: LayoutDashboard },
    { href: '/admin/workspaces', label: 'Workspaces', icon: Building2 },
    { href: '/admin/users', label: 'Users & roles', icon: Users },
    { href: '/admin/billing', label: 'Billing & plans', icon: CreditCard },
    { href: '/admin/analytics', label: 'Analytics & exports', icon: BarChart3 },
    { href: '/admin/team', label: 'Admin team', icon: UserCog },
  ] },
  { group: 'Operations', items: [
    { href: '/admin/requests', label: 'Requests & demos', icon: Inbox },
    { href: '/admin/directory', label: 'Directory review', icon: FolderOpen },
    { href: '/admin/audit', label: 'Audit log', icon: ScrollText },
    { href: '/admin/settings', label: 'System settings', icon: Settings },
  ] },
]

function isActive(pathname: string, href: string) {
  return href === '/admin' ? pathname === '/admin' : pathname === href || pathname.startsWith(`${href}/`)
}

export function AdminShell({ email, children }: { email: string; children: ReactNode }) {
  const pathname = usePathname()
  // The admin console has its own persistent sidebar: it stays put across
  // navigation and only collapses when the admin chooses (remembered).
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => { setCollapsed(window.localStorage.getItem('admin-sidebar-collapsed') === '1') }, [])
  const toggleSidebar = () => setCollapsed((value) => {
    window.localStorage.setItem('admin-sidebar-collapsed', value ? '0' : '1')
    return !value
  })
  const flat = NAV.flatMap((section) => section.items)

  return (
    <div className="flex min-h-screen bg-background text-foreground">
      <aside className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card p-4 transition-[width] md:flex ${collapsed ? 'w-[4.5rem]' : 'w-64'}`}>
        <div className="flex items-center gap-3 border-b border-border px-1 pb-4">
          <span className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground"><ShieldCheck className="size-5" /></span>
          {!collapsed && (
            <div className="min-w-0 flex-1">
              <p className="font-semibold leading-tight">Prospect OS</p>
              <p className="text-xs text-muted-foreground">Platform console</p>
            </div>
          )}
          <button type="button" onClick={toggleSidebar} aria-label={collapsed ? 'Expand admin sidebar' : 'Collapse admin sidebar'} className="rounded-lg p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground">
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
          </button>
        </div>
        <nav aria-label="Admin" className="flex flex-1 flex-col gap-5 overflow-y-auto py-5">
          {NAV.map((section) => (
            <div key={section.group} className="flex flex-col gap-1">
              {!collapsed && <p className="px-3 pb-1 font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground">{section.group}</p>}
              {section.items.map(({ href, label, icon: Icon }) => {
                const active = isActive(pathname, href)
                return (
                  <Link key={href} href={href} title={collapsed ? label : undefined} aria-current={active ? 'page' : undefined} className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors ${collapsed ? 'justify-center px-0' : ''} ${active ? 'bg-primary/10 font-semibold text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground'}`}>
                    <Icon className="size-4 shrink-0" />{!collapsed && label}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>
        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2 px-1">{!collapsed && <p className="truncate text-xs text-muted-foreground" title={email}>{email}</p>}<ThemeToggle /></div>
          <Link href="/?restoreAdmin=1" title={collapsed ? 'Open workspace' : undefined} className={`flex items-center gap-2 rounded-xl border border-border px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-muted hover:text-foreground ${collapsed ? 'justify-center px-0' : ''}`}><ArrowLeft className="size-4 shrink-0" />{!collapsed && 'Open workspace'}</Link>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-border bg-card/95 backdrop-blur md:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><ShieldCheck className="size-4" /></span>
              <p className="text-sm font-semibold">Platform console</p>
            </div>
            <div className="flex items-center gap-2"><ThemeToggle /><Link href="/?restoreAdmin=1" className="text-xs text-muted-foreground hover:text-foreground">Open workspace</Link></div>
          </div>
          <nav aria-label="Admin" className="flex gap-1 overflow-x-auto px-3 pb-2">
            {flat.map(({ href, label }) => {
              const active = isActive(pathname, href)
              return <Link key={href} href={href} aria-current={active ? 'page' : undefined} className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-medium ${active ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>{label}</Link>
            })}
          </nav>
        </header>
        <main className="mx-auto w-full max-w-7xl flex-1 p-4 md:p-8">{children}</main>
      </div>
    </div>
  )
}
