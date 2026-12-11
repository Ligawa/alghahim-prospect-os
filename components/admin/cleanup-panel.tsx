'use client'

import { useCallback, useEffect, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Panel } from '@/components/admin/ui'

type Preview = {
  testSavedProspects: number
  testOpenTickets: number
  testOpenTasks: number
  testBookings: number
  testSequences: number
  testCampaigns: number
  datasetBusinesses: number
}

/**
 * Market-readiness cleanup (Wilson, 11 Dec 2026): archive TEST
 * records and clean the dataset in audited batches. Nothing deletes.
 */
export function CleanupPanel() {
  const [preview, setPreview] = useState<Preview | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const response = await fetch('/api/admin/cleanup', { cache: 'no-store' })
    const body = await response.json().catch(() => ({}))
    if (response.ok) setPreview(body.preview)
  }, [])
  useEffect(() => { void load() }, [load])

  async function run(action: string) {
    setBusy(true)
    setMessage('')
    try {
      const response = await fetch('/api/admin/cleanup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, batchSize: 1000 }),
      })
      const body = await response.json().catch(() => ({}))
      if (!response.ok) { setMessage(body.error ?? 'Cleanup could not run.'); return }
      setMessage(action === 'clean_dataset'
        ? `Cleaned ${body.result.cleaned} dataset rows (${body.result.quarantined} quarantined, ${body.result.remaining.toLocaleString()} remaining). Run again for the next batch.`
        : `Archived TEST records: ${JSON.stringify(body.result)}`)
      if (body.preview) setPreview(body.preview)
      else void load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <Panel title="Market-readiness cleanup" icon={Sparkles}
      description="Archive TEST records and clean the dataset (canonical categories, normalised phones, quarantine flags). Audited; nothing is deleted.">
      {preview ? (
        <ul className="grid gap-2 text-sm sm:grid-cols-2">
          <li>TEST saved prospects: <strong>{preview.testSavedProspects}</strong></li>
          <li>TEST open tickets: <strong>{preview.testOpenTickets}</strong></li>
          <li>TEST open tasks: <strong>{preview.testOpenTasks}</strong></li>
          <li>TEST bookings: <strong>{preview.testBookings}</strong></li>
          <li>TEST active sequences: <strong>{preview.testSequences}</strong></li>
          <li>TEST campaigns: <strong>{preview.testCampaigns}</strong></li>
          <li>Dataset businesses: <strong>{preview.datasetBusinesses.toLocaleString()}</strong></li>
        </ul>
      ) : <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="size-4 animate-spin" />Loading cleanup preview</p>}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" disabled={busy} onClick={() => void run('archive_test_records')}>
          {busy && <Loader2 className="size-4 animate-spin" />}Archive TEST records
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={() => void run('clean_dataset')}>
          Clean next 1,000 dataset rows
        </Button>
      </div>
      {message && <p role="status" className="mt-3 text-sm text-muted-foreground">{message}</p>}
    </Panel>
  )
}
