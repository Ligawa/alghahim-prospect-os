'use client'

import { type FormEvent, useState } from 'react'
import { CheckCircle2, Loader2, Send } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, ErrorNote, inputClass, marketingSend } from '@/components/marketing-shared'

export function LinkedInPanel({ workspaceId, canManage, onReconnect }: { workspaceId: string; canManage: boolean; onReconnect?: () => void }) {
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [done, setDone] = useState(false)

  async function publish(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setDone(false)
    try {
      await marketingSend('/api/marketing/linkedin', 'POST', { workspaceId, text })
      setText('')
      setDone(true)
    } catch (reason) {
      setError(reason)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <Card title="Post to LinkedIn (personal profile)" description="Publish an update to the connected personal LinkedIn profile — not a company Page. Company Page posting needs LinkedIn Community Management API approval (w_organization_social), which does not exist yet. It goes live immediately and is recorded with its source.">
        <form onSubmit={publish} className="flex flex-col gap-3">
          <label htmlFor="linkedin-post" className="sr-only">LinkedIn post</label>
          <textarea id="linkedin-post" value={text} onChange={(event) => setText(event.target.value)} rows={6} maxLength={3000} required disabled={!canManage} placeholder="Share an insight, a launch or a result your prospects care about." className={inputClass} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">{text.length.toLocaleString()} / 3,000</span>
            <Button type="submit" disabled={busy || !text.trim() || !canManage}>{busy ? <Loader2 className="animate-spin" /> : <Send />}Publish to LinkedIn</Button>
          </div>
          {!canManage && <p className="text-sm text-muted-foreground">Only the Workspace Owner/Admin can publish.</p>}
          {done && <p className="flex items-center gap-2 text-sm text-primary"><CheckCircle2 className="size-4" />Your post is live on the connected personal LinkedIn profile.</p>}
          <ErrorNote error={error} onReconnect={onReconnect} />
        </form>
      </Card>
      <p className="text-sm text-muted-foreground">LinkedIn only shares page and ad analytics with apps approved for its Community Management and Marketing APIs, so analytics for LinkedIn appear here once that approval is granted to your app.</p>
    </div>
  )
}
