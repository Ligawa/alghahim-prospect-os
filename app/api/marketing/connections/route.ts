import { NextResponse } from 'next/server'
import { authorizeMarketing, findConnection } from '@/lib/marketing'

const MANAGED_MESSAGE = 'Social accounts are connected once by the platform administrator and shared with every workspace.'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const auth = await authorizeMarketing(workspaceId)
  if ('response' in auth) return auth.response
  const [meta, linkedin] = await Promise.all([findConnection(auth.service, workspaceId, 'meta'), findConnection(auth.service, workspaceId, 'linkedin')])
  const summarize = (provider: 'meta' | 'linkedin', row: Awaited<ReturnType<typeof findConnection>>) => row && {
    provider,
    display_name: row.display_name,
    token_expires_at: row.token_expires_at,
    scopes: row.scopes,
    created_at: row.created_at,
    expired: Boolean(row.token_expires_at && new Date(row.token_expires_at).getTime() < Date.now()),
  }
  return NextResponse.json({
    canManage: auth.role === 'workspace_admin',
    connections: { ...(meta && { meta: summarize('meta', meta) }), ...(linkedin && { linkedin: summarize('linkedin', linkedin) }) },
  })
}

export async function POST() {
  return NextResponse.json({ error: MANAGED_MESSAGE }, { status: 403 })
}

export async function DELETE() {
  return NextResponse.json({ error: MANAGED_MESSAGE }, { status: 403 })
}
