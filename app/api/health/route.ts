import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'

/** Public uptime probe (Security PR-E). No detail leaks: ok/degraded only. */
export async function GET() {
  let database = false
  try {
    const { error } = await createServiceClient().from('workspaces').select('id', { head: true, count: 'exact' }).limit(1)
    database = !error
  } catch { database = false }
  return NextResponse.json(
    { status: database ? 'ok' : 'degraded', database, time: new Date().toISOString() },
    { status: database ? 200 : 503, headers: { 'Cache-Control': 'no-store' } },
  )
}
