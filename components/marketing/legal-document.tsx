import type { ReactNode } from 'react'
import { SiteFooter } from '@/components/marketing/site-footer'
import { SiteHeader } from '@/components/marketing/site-header'

/** Render **bold** inline spans; everything else is plain text. */
function inline(text: string): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith('**') && part.endsWith('**')
      ? <strong key={i} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
      : part,
  )
}

type Block =
  | { kind: 'h2'; text: string }
  | { kind: 'h3'; text: string }
  | { kind: 'p'; text: string }
  | { kind: 'ul'; items: string[] }
  | { kind: 'ol'; items: string[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

function parse(markdown: string): Block[] {
  const blocks: Block[] = []
  const lines = markdown.split('\n')
  let i = 0
  while (i < lines.length) {
    const line = lines[i].trim()
    if (!line) { i += 1; continue }
    if (line.startsWith('### ')) { blocks.push({ kind: 'h3', text: line.slice(4) }); i += 1; continue }
    if (line.startsWith('## ')) { blocks.push({ kind: 'h2', text: line.slice(3) }); i += 1; continue }
    if (line.startsWith('|')) {
      const rows: string[][] = []
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        const cells = lines[i].trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())
        if (!cells.every((c) => /^-+$/.test(c))) rows.push(cells)
        i += 1
      }
      if (rows.length) blocks.push({ kind: 'table', head: rows[0], rows: rows.slice(1) })
      continue
    }
    if (line.startsWith('- ')) {
      const items: string[] = []
      while (i < lines.length && lines[i].trim().startsWith('- ')) { items.push(lines[i].trim().slice(2)); i += 1 }
      blocks.push({ kind: 'ul', items })
      continue
    }
    if (/^\d+\.\s/.test(line)) {
      const items: string[] = []
      while (i < lines.length && /^\d+\.\s/.test(lines[i].trim())) { items.push(lines[i].trim().replace(/^\d+\.\s/, '')); i += 1 }
      blocks.push({ kind: 'ol', items })
      continue
    }
    const para = [line]
    i += 1
    while (i < lines.length && lines[i].trim() && !/^(#{2,3}\s|- |\d+\.\s|\|)/.test(lines[i].trim())) {
      para.push(lines[i].trim()); i += 1
    }
    blocks.push({ kind: 'p', text: para.join(' ') })
  }
  return blocks
}

export function LegalDocument({ title, intro, markdown }: { title: string; intro: string; markdown: string }) {
  const blocks = parse(markdown)
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <SiteHeader />
      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-14 sm:px-6 lg:py-20">
        <header className="max-w-3xl">
          <p className="text-sm font-medium text-primary">Alghahim Prospect OS</p>
          <h1 className="mt-2 text-balance text-4xl font-semibold tracking-tight sm:text-5xl">{title}</h1>
          <p className="mt-5 text-pretty text-lg leading-relaxed text-muted-foreground">{intro}</p>
        </header>
        <div className="mt-10 flex flex-col gap-5">
          {blocks.map((block, i) => {
            switch (block.kind) {
              case 'h2':
                return <h2 key={i} className="mt-8 text-2xl font-semibold tracking-tight">{block.text}</h2>
              case 'h3':
                return <h3 key={i} className="mt-4 text-lg font-semibold">{block.text}</h3>
              case 'ul':
                return (
                  <ul key={i} className="flex list-disc flex-col gap-2 pl-5 leading-relaxed text-muted-foreground marker:text-primary">
                    {block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}
                  </ul>
                )
              case 'ol':
                return (
                  <ol key={i} className="flex list-decimal flex-col gap-2 pl-5 leading-relaxed text-muted-foreground marker:font-medium marker:text-foreground">
                    {block.items.map((item, j) => <li key={j}>{inline(item)}</li>)}
                  </ol>
                )
              case 'table':
                return (
                  <div key={i} className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-card">
                        <tr>{block.head.map((cell, j) => <th key={j} className="px-4 py-3 font-semibold">{inline(cell)}</th>)}</tr>
                      </thead>
                      <tbody>
                        {block.rows.map((row, j) => (
                          <tr key={j} className="border-t border-border">
                            {row.map((cell, k) => <td key={k} className="px-4 py-3 leading-relaxed text-muted-foreground">{inline(cell)}</td>)}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )
              default:
                return <p key={i} className="leading-relaxed text-muted-foreground">{inline(block.text)}</p>
            }
          })}
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
