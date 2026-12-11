import { NextResponse } from 'next/server'
import { linkedinAuthUrl, linkedinConfigured, linkedinSetupMessage } from '@/lib/linkedin-integration'
import { authorizeLinkedInUser } from '@/lib/linkedin-server'
import { originOf, signState } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const origin = originOf(request)
  if (!linkedinConfigured()) {
    return NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', linkedin: 'setup_required', detail: linkedinSetupMessage() ?? '' })}`)
  }
  const auth = await authorizeLinkedInUser(workspaceId)
  if ('response' in auth) {
    return auth.response!.status === 401 ? NextResponse.redirect(`${origin}/login`) : auth.response!
  }
  const state = signState({ w: workspaceId!, u: auth.user.id, p: 'linkedin' })
  return NextResponse.redirect(linkedinAuthUrl({ clientId: process.env.LINKEDIN_CLIENT_ID!, origin, state }))
}
