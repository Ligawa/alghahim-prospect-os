'use client'

import { useRef, useState } from 'react'
import { FileUp, Loader2, Upload } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { MAX_IMPORT_ROWS, parseCsv } from '@/lib/import-dedupe'

/**
 * Phase 1 §3.5 — CSV import with a pre-import dedupe preview.
 *
 * The file is parsed client-side with the same parser the server uses
 * (lib/import-dedupe.ts). Nothing is written until the user has seen the
 * preview and pressed Confirm import: the preview request only reads,
 * and the confirm request writes only confirmed-new rows plus the
 * probable duplicates the user explicitly kept.
 */

const MAX_FILE_BYTES = 5 * 1024 * 1024

type PreviewRow = {
  index: number
  status: string
  reason: string | null
  company: string
  email: string
  phone: string
  city: string
  category: string
}

type Preview = {
  total: number
  newCount: number
  exactDuplicates: number
  probableDuplicates: number
  skippedNoContact: number
  skippedNoName: number
  skippedInvalid: number
  rows: PreviewRow[]
}

export function CsvImport({ workspaceId, onImported }: {
  workspaceId: string | null
  onImported: () => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [fileName, setFileName] = useState('')
  const [parsedRows, setParsedRows] = useState<string[][] | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [keptProbable, setKeptProbable] = useState<number[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState('')

  const probableRows = (preview?.rows ?? []).filter((row) => row.status === 'probable-duplicate')
  const skippedRows = (preview?.rows ?? []).filter((row) => row.status.startsWith('skipped'))

  async function postImport(body: Record<string, unknown>) {
    const response = await fetch('/api/crm/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const payload = await response.json().catch(() => ({})) as Record<string, unknown>
    if (!response.ok) throw new Error(typeof payload.error === 'string' ? payload.error : 'CSV import failed.')
    return payload
  }

  async function handleFile(file: File) {
    setError('')
    setResult('')
    setPreview(null)
    setParsedRows(null)
    setKeptProbable([])
    if (!workspaceId) {
      setError('A workspace is required to import a CSV.')
      return
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('The file is larger than 5 MB. Split it into smaller files and import them one at a time.')
      return
    }
    setFileName(file.name)
    setBusy(true)
    try {
      const text = await file.text()
      const { header, rows } = parseCsv(text)
      if (!header.length) throw new Error('The file has no header row. Add the column names as the first row and try again.')
      if (rows.length > MAX_IMPORT_ROWS) throw new Error(`The file has ${rows.length.toLocaleString()} rows. Import is limited to ${MAX_IMPORT_ROWS.toLocaleString()} rows per file — split it and import it in parts.`)
      const allRows = [header, ...rows]
      setParsedRows(allRows)
      const payload = await postImport({ workspaceId, rows: allRows, previewOnly: true })
      setPreview(payload.preview as Preview)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The file could not be read.')
    } finally {
      setBusy(false)
    }
  }

  async function handleConfirm() {
    if (!workspaceId || !parsedRows || !preview) return
    setError('')
    setResult('')
    setBusy(true)
    try {
      const payload = await postImport({ workspaceId, rows: parsedRows, confirmed: true, keepProbable: keptProbable })
      const inserted = typeof payload.inserted === 'number' ? payload.inserted : 0
      const skipped = typeof payload.skipped === 'number' ? payload.skipped : 0
      setResult(`Import complete: ${inserted.toLocaleString()} ${inserted === 1 ? 'company' : 'companies'} added, ${skipped.toLocaleString()} ${skipped === 1 ? 'row' : 'rows'} skipped.`)
      setPreview(null)
      setParsedRows(null)
      setKeptProbable([])
      setFileName('')
      onImported()
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The import could not be completed.')
    } finally {
      setBusy(false)
    }
  }

  function toggleKeepProbable(index: number, keep: boolean) {
    setKeptProbable((current) => keep ? [...current, index] : current.filter((kept) => kept !== index))
  }

  return <section className="space-y-4 rounded-2xl border border-border bg-background p-5">
    <div>
      <h3 className="font-semibold">Import companies from CSV</h3>
      <p className="mt-1 text-sm text-muted-foreground">Upload a CSV with the dataset columns (Business name, Email, Phone, Website, City, Country, Business category…). Rows already saved, or already in the East Africa dataset, are skipped — nothing is written until you confirm the preview below.</p>
    </div>
    <input
      ref={inputRef}
      type="file"
      accept=".csv"
      className="hidden"
      onChange={(event) => {
        const file = event.target.files?.[0]
        if (file) void handleFile(file)
        event.target.value = ''
      }}
    />
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="outline" onClick={() => inputRef.current?.click()} disabled={busy || !workspaceId}>
        {busy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <FileUp data-icon="inline-start" />}
        {fileName ? fileName : 'Choose CSV file'}
      </Button>
      <span className="text-xs text-muted-foreground">.csv only · max 5 MB · max {MAX_IMPORT_ROWS.toLocaleString()} rows</span>
    </div>
    {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{error}</p>}
    {result && <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950 dark:text-emerald-200">{result}</p>}
    {preview && <div className="space-y-4">
      <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted-foreground">Rows in file</dt><dd className="mt-1 text-lg font-semibold">{preview.total.toLocaleString()}</dd></div>
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3 dark:border-emerald-900 dark:bg-emerald-950/20"><dt className="text-xs text-muted-foreground">New — will be added</dt><dd className="mt-1 text-lg font-semibold text-emerald-700 dark:text-emerald-300">{preview.newCount.toLocaleString()}</dd></div>
        <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted-foreground">Exact duplicates — skipped</dt><dd className="mt-1 text-lg font-semibold">{preview.exactDuplicates.toLocaleString()}</dd></div>
        <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted-foreground">Probable duplicates — review</dt><dd className="mt-1 text-lg font-semibold">{preview.probableDuplicates.toLocaleString()}</dd></div>
        <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted-foreground">No contact point — skipped</dt><dd className="mt-1 text-lg font-semibold">{preview.skippedNoContact.toLocaleString()}</dd></div>
        <div className="rounded-xl border border-border p-3"><dt className="text-xs text-muted-foreground">Missing name / invalid — skipped</dt><dd className="mt-1 text-lg font-semibold">{(preview.skippedNoName + preview.skippedInvalid).toLocaleString()}</dd></div>
      </dl>
      {probableRows.length > 0 && <div>
        <h4 className="text-sm font-semibold">Probable duplicates — tick the ones to keep</h4>
        <p className="mt-1 text-xs text-muted-foreground">Same business name and city as a company already in the CRM. Unticked rows are not imported.</p>
        <ul className="mt-2 space-y-2">
          {probableRows.map((row) => <li key={row.index} className="flex items-start gap-3 rounded-xl border border-border p-3 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-4 accent-emerald-600"
              checked={keptProbable.includes(row.index)}
              onChange={(event) => toggleKeepProbable(row.index, event.target.checked)}
              aria-label={`Keep ${row.company || 'unnamed company'}`}
            />
            <span className="min-w-0"><span className="font-medium">{row.company || 'Unnamed company'}</span>{row.city ? ` · ${row.city}` : ''}{row.email ? <span className="block truncate text-xs text-muted-foreground">{row.email}</span> : null}<span className="block text-xs text-muted-foreground">{row.reason}</span></span>
          </li>)}
        </ul>
      </div>}
      {skippedRows.length > 0 && <details className="text-sm">
        <summary className="cursor-pointer font-medium">Skipped rows ({skippedRows.length}) — why each was skipped</summary>
        <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
          {skippedRows.map((row) => <li key={row.index}>{row.company || `Row ${row.index + 2}`} — {row.reason ?? row.status}</li>)}
        </ul>
      </details>}
      <Button
        className="bg-emerald-600 text-white hover:bg-emerald-700"
        onClick={() => void handleConfirm()}
        disabled={busy || !preview}
      >
        {busy ? <Loader2 data-icon="inline-start" className="animate-spin" /> : <Upload data-icon="inline-start" />}
        Confirm import{preview.newCount || keptProbable.length ? ` — add ${preview.newCount + keptProbable.length} ${preview.newCount + keptProbable.length === 1 ? 'company' : 'companies'}` : ''}
      </Button>
    </div>}
  </section>
}
