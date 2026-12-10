'use client'

import { useState } from 'react'
import { Check, Copy } from 'lucide-react'

/** An email address shown as text, with a copy button and "Copied" feedback. */
export function CopyEmail({ email, className }: { email: string; className?: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <button
      type="button"
      title="Copy email address"
      onClick={async (event) => {
        event.stopPropagation()
        try {
          await navigator.clipboard.writeText(email)
          setCopied(true)
          setTimeout(() => setCopied(false), 2000)
        } catch {
          // Clipboard may be unavailable; the address is still visible text.
        }
      }}
      className={`inline-flex max-w-full items-center gap-1 truncate text-xs text-muted-foreground hover:text-foreground ${className ?? ''}`}
    >
      <span className="truncate">{email}</span>
      {copied ? <Check className="size-3.5 shrink-0 text-emerald-600" /> : <Copy className="size-3.5 shrink-0" />}
      {copied && <span className="shrink-0 text-emerald-600">Copied</span>}
    </button>
  )
}
