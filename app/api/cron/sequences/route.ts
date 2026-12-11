import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { processDueSequenceSteps } from '@/lib/sequence-sender'

// Not scheduled in vercel.json. Sequences are sent from the Sequences page;
// this endpoint stays available for an external scheduler that sends the
// CRON_SECRET bearer token, mirroring app/api/cron/campaigns/route.ts.
export async function GET(request: Request) {
  const secret = request.headers.get('authorization')
  if (!process.env.CRON_SECRET || secret !== `Bearer ${process.env.CRON_SECRET}`) return NextResponse.json({ error: 'Unauthorized.' }, { status: 401 })
  try { return NextResponse.json(await processDueSequenceSteps(createServiceClient())) } catch (error) { return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to process sequences.' }, { status: 500 }) }
}
