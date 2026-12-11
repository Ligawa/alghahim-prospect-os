import { NextResponse } from 'next/server'
import { authorizeMarketing, findConnection, type MarketingProvider } from '@/lib/marketing'
import { CONNECTIONS_MANAGED_MESSAGE, SOCIAL_CAPABILITIES, summarizeConnection } from '@/lib/social-connections'

/**
 * Per-workspace social connection status (§3.5): own vs shared-fallback
 * vs not connected vs expired, with the date last checked. Status is
 * read live from the connection rows on every request; whether the
 * provider granted the requested scopes beyond app admins/testers
 * cannot be verified from here and is stated in the guidance.
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeMarketing(workspaceId)
  if ('response' in auth) return auth.response
  const providers: MarketingProvider[] = ['meta', 'linkedin']
  const rows = await Promise.all(providers.map((provider) => findConnection(auth.service, workspaceId, provider)))
  const connections = Object.fromEntries(
    providers.map((provider, index) => [provider, summarizeConnection(provider, rows[index])]),
  )
  return NextResponse.json({
    canManage: auth.role === 'workspace_admin',
    connections,
    capabilities: SOCIAL_CAPABILITIES,
  })
}

// Connecting happens through GET /api/marketing/connect/[provider]
// (workspace admins connect their own account); this route only reports
// status. The old 403 text claimed shared-only and contradicted that.
export async function POST() {
  return NextResponse.json({ error: CONNECTIONS_MANAGED_MESSAGE }, { status: 403 })
}

export async function DELETE() {
  return NextResponse.json({ error: CONNECTIONS_MANAGED_MESSAGE }, { status: 403 })
}
