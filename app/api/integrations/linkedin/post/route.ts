import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { LINKEDIN_POST_URL, isMissingTableError, linkedinConfigured, linkedinPostPayload, linkedinSetupMessage, validateLinkedInPost } from '@/lib/linkedin-integration'
import { authorizeLinkedInUser } from '@/lib/linkedin-server'
import { decryptSmtpPassword } from '@/lib/smtp-crypto'

/** Manual member post only. User confirms exact text. No automation. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeLinkedInUser(workspaceId)
  if ('response' in auth) return auth.response
  if (!linkedinConfigured()) return NextResponse.json({ error: linkedinSetupMessage(), status: 'setup_required' }, { status: 503 })
  const validated = validateLinkedInPost(body)
  if (!validated.ok) return NextResponse.json({ error: validated.error }, { status: validated.status })

  const { data: row, error } = await auth.service.from('user_linkedin_connections')
    .select('external_id, access_token_encrypted, token_expires_at')
    .eq('workspace_id', workspaceId!).eq('user_id', auth.user.id).maybeSingle()
  if (isMissingTableError(error)) return NextResponse.json({ error: 'Apply migration 202612110012_linkedin_user_connections.sql, then reconnect.', status: 'migration_required' }, { status: 503 })
  if (!row) return NextResponse.json({ error: 'Connect your LinkedIn first.', status: 'not_connected' }, { status: 409 })
  if (row.token_expires_at && new Date(row.token_expires_at).getTime() < Date.now()) {
    return NextResponse.json({ error: 'Your LinkedIn connection has expired. Reconnect to continue.', status: 'expired', reconnect: true }, { status: 401 })
  }
  const response = await fetch(LINKEDIN_POST_URL, {
    method: 'POST',
    headers: { Authorization: `Bearer ${decryptSmtpPassword(row.access_token_encrypted)}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' },
    body: JSON.stringify(linkedinPostPayload(row.external_id, validated.text)),
  })
  if (response.status === 401) return NextResponse.json({ error: 'LinkedIn rejected the saved connection. Reconnect to continue.', reconnect: true }, { status: 401 })
  if (!response.ok) {
    const detail = await response.json().catch(() => ({}))
    return NextResponse.json({ error: detail.message ?? `LinkedIn returned an error (${response.status}).` }, { status: 502 })
  }
  const id = response.headers.get('x-restli-id') ?? (await response.json().catch(() => ({}))).id ?? null
  await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'linkedin_post_published', metadata: { postId: id, source: 'linkedin_personal_profile_own', target: 'personal_profile', connectionScope: 'per_user' } })
  return NextResponse.json({ ok: true, id })
}
