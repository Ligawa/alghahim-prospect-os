'use client'

import { useState } from 'react'
import useSWR from 'swr'
import { MessageSquare, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'

type SmsStatus = { configured: boolean; sentLast30Days: number; recent: { id: string; recipient: string; status: string; error: string | null; created_at: string }[] }

const fetcher = async (url: string): Promise<SmsStatus> => {
  const response = await fetch(url)
  const payload = await response.json()
  if (!response.ok) throw new Error(payload.error ?? 'Could not load SMS status.')
  return payload
}

export function BirdSmsPanel({ workspaceId }: { workspaceId: string }) {
  const { data, error, mutate } = useSWR(workspaceId ? `/api/workspaces/${workspaceId}/sms` : null, fetcher)
  const [recipient, setRecipient] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null)

  async function sendTest() {
    setBusy(true)
    setMessage(null)
    const response = await fetch(`/api/workspaces/${workspaceId}/sms`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ recipient }) })
    const payload = await response.json().catch(() => ({}))
    setBusy(false)
    setMessage(response.ok ? { tone: 'ok', text: 'Test SMS accepted by Bird.' } : { tone: 'error', text: payload.error ?? 'Test SMS failed.' })
    mutate()
  }

  return (
    <section className="mt-6 rounded-2xl border border-border bg-card p-6" aria-labelledby="bird-sms-heading">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h3 id="bird-sms-heading" className="flex items-center gap-2 font-semibold"><MessageSquare className="size-4" />SMS via Bird (Kenya)</h3>
          <p className="mt-1 text-sm text-muted-foreground">SMS campaigns send through your Bird channel to Kenyan mobile numbers (+254). Each message ends with an opt-out notice.</p>
        </div>
        {data && <span className={`shrink-0 rounded-full px-2.5 py-1 text-xs font-medium ${data.configured ? 'bg-primary/10 text-primary' : 'bg-destructive/10 text-destructive'}`}>{data.configured ? 'Connected' : 'Not configured'}</span>}
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-destructive">{error.message}</p>}
      {data && !data.configured && <p className="mt-3 text-sm text-muted-foreground">Add BIRD_ACCESS_KEY, BIRD_WORKSPACE_ID and BIRD_CHANNEL_ID in project Vars to enable sending.</p>}
      {data?.configured && <p className="mt-3 text-sm text-muted-foreground">{data.sentLast30Days} SMS sent in the last 30 days.</p>}
      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input aria-label="Kenyan mobile number" className="h-10 flex-1 rounded-lg border border-input bg-background px-3 text-sm" type="tel" placeholder="0712 345 678 or +254712345678" value={recipient} onChange={(event) => setRecipient(event.target.value)} />
        <Button variant="outline" disabled={busy || !recipient.trim() || !data?.configured} onClick={sendTest}><Send className="mr-2 size-4" />{busy ? 'Sending...' : 'Send test SMS'}</Button>
      </div>
      {message && <p role="status" className={`mt-3 text-sm ${message.tone === 'ok' ? 'text-primary' : 'text-destructive'}`}>{message.text}</p>}
      {data && data.recent.length > 0 && (
        <ul className="mt-4 divide-y divide-border text-sm">
          {data.recent.map((item) => (
            <li key={item.id} className="flex items-center justify-between gap-3 py-2">
              <span className="font-mono text-xs">{item.recipient}</span>
              <span className={item.error ? 'text-destructive' : 'text-muted-foreground'}>{item.error ?? item.status}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
