import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { getAdminAnalytics } from '@/lib/admin-analytics'

export async function GET() {
  const auth = await requireAdminApi('analytics')
  if ('error' in auth) return auth.error
  return NextResponse.json(await getAdminAnalytics(auth.service))
}
