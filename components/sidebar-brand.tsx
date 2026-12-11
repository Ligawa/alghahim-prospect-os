'use client'

import { maskedAccountNumber } from '@/lib/account-number'

/**
 * Sidebar header branding (Wilson, 12 Dec 2026): circular Prospect OS
 * logo + masked 9-digit account number only — no name/tagline text,
 * and never the raw UUID. The logo file is the
 * actual Prospect OS logo delivered 11 Dec 2026 (public/images/logo.png).
 */
export function SidebarBrand({ accountId }: { accountId?: string | null }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src="/images/logo.png"
        alt="Prospect OS"
        className="size-10 shrink-0 rounded-full object-cover ring-1 ring-border"
      />
      <span
        className="min-w-0 truncate font-mono text-xs text-muted-foreground"
        aria-label={accountId ? `Account ID ${maskedAccountNumber(accountId)}` : undefined}
      >
        {accountId ? `ID ${maskedAccountNumber(accountId)}` : '…'}
      </span>
    </div>
  )
}
