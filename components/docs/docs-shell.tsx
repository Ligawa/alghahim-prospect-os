import type { ReactNode } from 'react'

export function DocsShell({ eyebrow, title, intro, children }: { eyebrow: string; title: string; intro: string; children: ReactNode }) {
  return (
    <main className="min-h-screen bg-[#fdf8f3] text-stone-900 dark:bg-stone-950 dark:text-stone-100">
      <header className="border-b border-stone-200 bg-white/80 dark:border-stone-800 dark:bg-stone-900/80">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-5 py-4">
          <a href="https://prospect.alghahim.co.ke" className="font-bold">Prospect OS <span className="font-normal text-stone-500">by Alghahim Africa Ltd</span></a>
          <nav className="flex gap-4 text-sm font-medium">
            <a className="hover:underline" href="https://docs.prospect.alghahim.co.ke">Documentation</a>
            <a className="hover:underline" href="https://api-docs.prospect.alghahim.co.ke">API documentation</a>
            <a className="hover:underline" href="https://prospect.alghahim.co.ke/pricing">Pricing</a>
            <a className="hover:underline" href="mailto:info@alghahim.co.ke">Contact</a>
          </nav>
        </div>
      </header>
      <div className="mx-auto max-w-5xl px-5 py-10">
        <p className="text-sm font-semibold uppercase tracking-widest text-amber-700 dark:text-amber-400">{eyebrow}</p>
        <h1 className="mt-2 text-4xl font-bold">{title}</h1>
        <p className="mt-4 max-w-3xl text-lg text-stone-600 dark:text-stone-300">{intro}</p>
        <div className="mt-10 space-y-10">{children}</div>
        <footer className="mt-14 border-t border-stone-200 pt-6 text-sm text-stone-500 dark:border-stone-800">
          Prospect OS · Alghahim Africa Ltd · <a className="underline" href="mailto:info@alghahim.co.ke">info@alghahim.co.ke</a> · +254 716 319 763
        </footer>
      </div>
    </main>
  )
}

export function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} className="rounded-2xl border border-stone-200 bg-white p-6 shadow-sm dark:border-stone-800 dark:bg-stone-900">
      <h2 className="text-2xl font-bold">{title}</h2>
      <div className="mt-3 space-y-3 leading-relaxed text-stone-700 dark:text-stone-300">{children}</div>
    </section>
  )
}
