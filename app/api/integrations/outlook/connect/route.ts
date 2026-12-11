import { NextResponse } from 'next/server'
import { outlookAuthUrl, outlookClientId, outlookConfigured, outlookSetupMessage, signOutlookState } from '@/lib/outlook-integration'
import { authorizeWorkspaceMember } from '@/lib/integration-server'
import { originOf } from '@/lib/marketing'

export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const origin = originOf(request)
  if (!outlookConfigured()) {
    return NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', outlook: 'setup_required', detail: outlookSetupMessage() ?? '' })}`)
  }
  const auth = await authorizeWorkspaceMember(workspaceId)
  if ('response' in auth) return auth.response!.status === 401 ? NextResponse.redirect(`${origin}/login`) : auth.response!
  const state = signOutlookState({ w: workspaceId!, u: auth.user.id })
  return NextResponse.redirect(outlookAuthUrl({ clientId: outlookClientId()!, origin, state }))
}
