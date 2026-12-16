'use client'
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'

export type DocsNavItem = { id: string; label: string; group: string }

export function DocsShell({ eyebrow, title, intro, nav, current, children }: {
  eyebrow: string; title: string; intro: string; nav: DocsNavItem[]; current: 'docs' | 'api'; children: ReactNode
}) {
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(nav[0]?.id ?? '')
  const [menuOpen, setMenuOpen] = useState(false)
  const articleRef = useRef<HTMLDivElement>(null)
  const groups = useMemo(() => [...new Set(nav.map((n) => n.group))], [nav])

  // Friendly in-page search: hide sections that don't match, show a note.
  useEffect(() => {
    const root = articleRef.current
    if (!root) return
    const q = query.trim().toLowerCase()
    let visible = 0
    root.querySelectorAll<HTMLElement>('[data-doc-section]').forEach((el) => {
      const match = !q || (el.textContent ?? '').toLowerCase().includes(q)
      el.style.display = match ? '' : 'none'
      if (match) visible++
    })
    const note = root.querySelector<HTMLElement>('[data-doc-noresults]')
    if (note) note.style.display = visible === 0 ? '' : 'none'
  }, [query])

  useEffect(() => {
    const onScroll = () => {
      let currentId = nav[0]?.id ?? ''
      for (const item of nav) {
        const el = document.getElementById(item.id)
        if (el && el.getBoundingClientRect().top <= 140) currentId = item.id
      }
      setActive(currentId)
    }
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [nav])

  const sidebar = (
    <nav aria-label="Documentation" className="space-y-6 text-sm">
      <div>
        <label htmlFor="docs-search" className="sr-only">Search this page</label>
        <input id="docs-search" value={query} onChange={(e) => setQuery(e.target.value)}
          placeholder="Search this page…" type="search"
          className="w-full rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm outline-none focus:border-amber-600 focus:ring-2 focus:ring-amber-200 dark:border-stone-700 dark:bg-stone-900" />
        {query && <button onClick={() => setQuery('')} className="mt-1 text-xs text-amber-800 underline dark:text-amber-300">Clear search</button>}
      </div>
      {groups.map((group) => (
        <div key={group}>
          <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-stone-500">{group}</p>
          <ul className="space-y-0.5 border-l border-stone-200 dark:border-stone-800">
            {nav.filter((n) => n.group === group).map((item) => (
              <li key={item.id}>
                <a href={`#${item.id}`} onClick={() => { setMenuOpen(false); setQuery('') }}
                  className={`-ml-px block border-l-2 py-1.5 pl-3 pr-2 ${active === item.id ? 'border-amber-600 font-semibold text-amber-900 dark:text-amber-200' : 'border-transparent text-stone-600 hover:text-stone-900 dark:text-stone-400 dark:hover:text-stone-100'}`}>
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <div className="rounded-xl bg-amber-50 p-4 text-[13px] leading-relaxed text-stone-700 dark:bg-stone-900 dark:text-stone-300">
        <p className="font-semibold text-stone-900 dark:text-stone-100">Need a hand?</p>
        <p className="mt-1">Email <a className="underline" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> or call <a className="underline" href="tel:+254716319763">+254 716 319 763</a>. Live chat in Prospect OS runs Mon–Fri, 08:00–17:00 EAT.</p>
      </div>
    </nav>
  )

  return (
    <main className="min-h-screen bg-white text-stone-800 dark:bg-stone-950 dark:text-stone-200">
      <header className="sticky top-0 z-40 border-b border-stone-200 bg-white/95 backdrop-blur dark:border-stone-800 dark:bg-stone-950/95">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3">
            <button className="rounded-lg border border-stone-300 px-2.5 py-1.5 text-sm lg:hidden dark:border-stone-700" onClick={() => setMenuOpen(!menuOpen)} aria-expanded={menuOpen}>☰ Menu</button>
            <a href="https://prospect.alghahim.co.ke" className="font-bold text-stone-900 dark:text-stone-50">Prospect OS <span className="hidden font-normal text-stone-500 sm:inline">by Alghahim Africa Ltd</span></a>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-900 dark:bg-amber-900/40 dark:text-amber-200">Docs</span>
          </div>
          <nav className="flex gap-1 text-sm font-medium sm:gap-2">
            <a className={`rounded-lg px-2.5 py-1.5 ${current === 'docs' ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'hover:bg-stone-100 dark:hover:bg-stone-900'}`} href="https://docs.prospect.alghahim.co.ke">Guides</a>
            <a className={`rounded-lg px-2.5 py-1.5 ${current === 'api' ? 'bg-stone-900 text-white dark:bg-stone-100 dark:text-stone-900' : 'hover:bg-stone-100 dark:hover:bg-stone-900'}`} href="https://api-docs.prospect.alghahim.co.ke">API reference</a>
            <a className="hidden rounded-lg px-2.5 py-1.5 hover:bg-stone-100 sm:block dark:hover:bg-stone-900" href="https://prospect.alghahim.co.ke/pricing">Pricing</a>
            <a className="rounded-lg bg-amber-600 px-3 py-1.5 font-semibold text-white hover:bg-amber-700" href="https://prospect.alghahim.co.ke/signup">Start free pilot</a>
          </nav>
        </div>
        {menuOpen && <div className="max-h-[70vh] overflow-y-auto border-t border-stone-200 px-4 py-4 lg:hidden dark:border-stone-800">{sidebar}</div>}
      </header>

      <div className="mx-auto grid max-w-7xl gap-10 px-4 sm:px-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <aside className="sticky top-[57px] hidden h-[calc(100vh-57px)] overflow-y-auto py-8 pr-2 lg:block">{sidebar}</aside>
        <div ref={articleRef} className="min-w-0 max-w-3xl py-8 pb-20">
          <nav aria-label="Breadcrumb" className="text-[13px] text-stone-500">
            <a className="hover:underline" href="https://prospect.alghahim.co.ke">Prospect OS</a>
            <span aria-hidden> / </span>
            <span>{eyebrow}</span>
            <span aria-hidden> / </span>
            <span className="font-medium text-stone-800 dark:text-stone-200">{title}</span>
          </nav>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-stone-900 sm:text-4xl dark:text-stone-50">{title}</h1>
          <p className="mt-3 text-lg leading-relaxed text-stone-600 dark:text-stone-400">{intro}</p>
          <p data-doc-noresults style={{ display: 'none' }} className="mt-8 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm dark:border-amber-800 dark:bg-amber-950/40">
            Nothing on this page matches “{query}”. Try a shorter word, or <button className="underline" onClick={() => setQuery('')}>clear the search</button> to see everything again.
          </p>
          {children}
          <footer className="mt-16 border-t border-stone-200 pt-6 text-sm text-stone-500 dark:border-stone-800">
            <p>Prospect OS by Alghahim Africa Ltd · <a className="underline" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> · <a className="underline" href="tel:+254716319763">+254 716 319 763</a></p>
            <p className="mt-1"><a className="underline" href="https://prospect.alghahim.co.ke/privacy">Privacy</a> · <a className="underline" href="https://prospect.alghahim.co.ke/terms">Terms</a> · <a className="underline" href="https://docs.prospect.alghahim.co.ke">Guides</a> · <a className="underline" href="https://api-docs.prospect.alghahim.co.ke">API reference</a></p>
          </footer>
        </div>
      </div>
    </main>
  )
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} data-doc-section className="mt-12 scroll-mt-24">
      <h2 className="group text-2xl font-bold tracking-tight text-stone-900 dark:text-stone-50">
        <a href={`#${id}`} className="no-underline">{title} <span className="text-amber-600 opacity-0 group-hover:opacity-100">#</span></a>
      </h2>
      <div className="mt-3 space-y-4 leading-relaxed [&_a]:font-medium [&_a]:text-amber-800 [&_a]:underline [&_code]:rounded [&_code]:bg-stone-100 [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:font-mono [&_code]:text-[0.9em] dark:[&_a]:text-amber-300 dark:[&_code]:bg-stone-800">{children}</div>
    </section>
  )
}

export function Steps({ items }: { items: ReactNode[] }) {
  return (
    <ol className="space-y-3">
      {items.map((item, i) => (
        <li key={i} className="flex gap-3">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-amber-600 text-xs font-bold text-white">{i + 1}</span>
          <span>{item}</span>
        </li>
      ))}
    </ol>
  )
}

export function Callout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="rounded-xl border-l-4 border-amber-500 bg-amber-50 p-4 text-[15px] dark:bg-amber-950/30">
      <p className="font-semibold text-stone-900 dark:text-stone-100">{title}</p>
      <div className="mt-1">{children}</div>
    </div>
  )
}

export function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="overflow-hidden rounded-xl bg-stone-900 text-stone-100">
      <div className="flex items-center justify-between border-b border-stone-700 px-4 py-2 text-xs text-stone-400">
        <span>{label}</span>
        <button className="rounded px-2 py-0.5 hover:bg-stone-800 hover:text-white" onClick={async () => { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 2000) }}>
          {copied ? 'Copied ✓' : 'Copy'}
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-mono text-[13px] leading-relaxed">{code}</pre>
    </div>
  )
}

export function DocTable({ head, rows }: { head: string[]; rows: ReactNode[][] }) {
  return (
    <div className="overflow-x-auto rounded-xl border border-stone-200 dark:border-stone-800">
      <table className="w-full text-left text-sm">
        <thead><tr className="bg-stone-50 dark:bg-stone-900">{head.map((h) => <th key={h} className="px-4 py-2.5 font-semibold text-stone-900 dark:text-stone-100">{h}</th>)}</tr></thead>
        <tbody>{rows.map((row, i) => (
          <tr key={i} className="border-t border-stone-200 dark:border-stone-800">{row.map((cell, j) => <td key={j} className="px-4 py-2.5 align-top">{cell}</td>)}</tr>
        ))}</tbody>
      </table>
    </div>
  )
}

export function Method({ verb }: { verb: string }) {
  const color = verb === 'GET' ? 'bg-emerald-100 text-emerald-800' : verb === 'POST' ? 'bg-sky-100 text-sky-800' : verb === 'PATCH' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-800'
  return <span className={`inline-block rounded px-1.5 py-0.5 font-mono text-[11px] font-bold ${color}`}>{verb}</span>
}
