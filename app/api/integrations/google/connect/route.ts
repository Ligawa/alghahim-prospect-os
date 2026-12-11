import { NextResponse } from 'next/server'
import { googleAuthUrl, googleClientId, googleConfigured, googleSetupMessage, signGoogleState } from '@/lib/google-integration'
import { authorizeWorkspaceMember } from '@/lib/integration-server'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const origin = originOf(request)
  if (!googleConfigured()) {
    return NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', google: 'setup_required', detail: googleSetupMessage() ?? '' })}`)
  }
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response!.status === 401 ? NextResponse.redirect(`${origin}/login`) : auth.response!
  const state = signGoogleState({ w: workspaceId!, u: auth.user.id })
  return NextResponse.redirect(googleAuthUrl({ clientId: googleClientId()!, origin, state }))
}
