import { NextResponse } from 'next/server'
import { gmailReceivingStatus } from '@/lib/gmail-reply-detection'
import { authorizeWorkspaceMember } from '@/lib/integration-server'

/**
 * Reply-detection architecture endpoint. Gated setup_required until
 * restricted-scope + CASA approval; no restricted scope is requested.
 */
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  return NextResponse.json(gmailReceivingStatus(), { status: 503 })
}
