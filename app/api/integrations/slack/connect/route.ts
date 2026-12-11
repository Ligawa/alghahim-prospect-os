import { NextResponse } from 'next/server'
import { slackAuthUrl, slackConfigured, slackSetupMessage } from '@/lib/slack-integration'
import { authorizeSlackUser } from '@/lib/slack-server'
import { originOf, signState } from '@/lib/marketing'
export async function GET(request: Request) {
  const workspaceId = new URL(request.url).searchParams.get('workspaceId')
  const origin = originOf(request)
  if (!slackConfigured()) return NextResponse.redirect(`${origin}/?${new URLSearchParams({ view: 'Settings', slack: 'setup_required', detail: slackSetupMessage() ?? '' })}`)
  const auth = await authorizeSlackUser(workspaceId)
  if ('response' in auth) return auth.response!.status === 401 ? NextResponse.redirect(`${origin}/login`) : auth.response!
  const state = signState({ w: workspaceId!, u: auth.user.id, p: 'slack' })
  return NextResponse.redirect(slackAuthUrl({ clientId: process.env.SLACK_CLIENT_ID!, origin, state }))
}
