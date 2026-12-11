import { NextResponse } from 'next/server'
import { driveListUrl, googleConfigured, googleSetupMessage } from '@/lib/google-integration'
import { authorizeWorkspaceMember, validAccessToken } from '@/lib/integration-server'

/** List Drive files Prospect OS created/opened (drive.file scope only). */
export async function GET(request: Request) {
  const url = new URL(request.url)
  const workspaceId = url.searchParams.get('workspaceId')
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response
  if (!googleConfigured()) return NextResponse.json({ error: googleSetupMessage(), status: 'setup_required' }, { status: 503 })
  const token = await validAccessToken(auth.service, 'google', workspaceId!, auth.user.id)
  if ('error' in token) return NextResponse.json({ error: token.error, status: token.code }, { status: token.status })
  const response = await fetch(driveListUrl(url.searchParams.get('q')), { headers: { Authorization: `Bearer ${token.token}` } })
  if (response.status === 401) return NextResponse.json({ error: 'Google rejected the saved connection. Reconnect to continue.', status: 'expired' }, { status: 401 })
  if (!response.ok) return NextResponse.json({ error: `Google Drive returned an error (${response.status}).` }, { status: 502 })
  const body = await response.json().catch(() => ({}))
  return NextResponse.json({
    note: 'drive.file scope: only files created or opened by Prospect OS are visible.',
    files: (body.files ?? []).map((f: Record<string, unknown>) => ({
      id: f.id, name: f.name, mimeType: f.mimeType, modifiedTime: f.modifiedTime,
      webViewLink: f.webViewLink ?? null, size: f.size ?? null,
    })),
  })
}
