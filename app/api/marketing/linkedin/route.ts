import { NextResponse } from 'next/server'
import { recordAuditEvent } from '@/lib/audit'
import { MarketingError, authorizeMarketing, getConnection, marketingErrorResponse } from '@/lib/marketing'
import { postSourceLabel } from '@/lib/social-connections'

/** Publishes to the connected PERSONAL profile only (w_member_social).
 * No company-Page permission exists; no scraping/automation ever. */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const workspaceId = typeof body.workspaceId === 'string' ? body.workspaceId : null
  const auth = await authorizeMarketing(workspaceId, { admin: true })
  if ('response' in auth) return auth.response
  const text = String(body.text ?? '').trim()
  if (!text || text.length > 3000) return NextResponse.json({ error: 'Write a post under 3,000 characters.' }, { status: 400 })
  try {
    const connection = await getConnection(auth.service, workspaceId!, 'linkedin')
    if (!connection.external_id) throw new MarketingError('Reconnect LinkedIn to continue.', 401, true)
    const response = await fetch('https://api.linkedin.com/v2/ugcPosts', {
      method: 'POST',
      headers: { Authorization: `Bearer ${connection.token}`, 'Content-Type': 'application/json', 'X-Restli-Protocol-Version': '2.0.0' },
      body: JSON.stringify({
        author: `urn:li:person:${connection.external_id}`,
        lifecycleState: 'PUBLISHED',
        specificContent: { 'com.linkedin.ugc.ShareContent': { shareCommentary: { text }, shareMediaCategory: 'NONE' } },
        visibility: { 'com.linkedin.ugc.MemberNetworkVisibility': 'PUBLIC' },
      }),
    })
    if (response.status === 401) throw new MarketingError('LinkedIn rejected the saved connection. Reconnect to continue.', 401, true)
    if (!response.ok) {
      const detail = await response.json().catch(() => ({}))
      throw new MarketingError(detail.message ?? `LinkedIn returned an error (${response.status}).`)
    }
    const id = response.headers.get('x-restli-id') ?? (await response.json().catch(() => ({}))).id ?? null
    await recordAuditEvent(auth.service, { workspaceId: workspaceId!, actorId: auth.user.id, eventType: 'linkedin_post_published', metadata: { postId: id, source: postSourceLabel('linkedin', connection.source), target: 'personal_profile', connectionSource: connection.source } })
    return NextResponse.json({ ok: true, id })
  } catch (error) {
    return marketingErrorResponse(error)
  }
}
