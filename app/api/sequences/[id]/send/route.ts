import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { processDueSequenceSteps } from '@/lib/sequence-sender'
import { billingWriteGuard } from '@/lib/entitlements'

export const maxDuration = 60

/** Manual send for one sequence: process its due steps now. */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const { data: sequence } = await supabase.from('sequences').select('id, status, workspace_id').eq('id', id).eq('user_id', user.id).maybeSingle()
  if (!sequence) return NextResponse.json({ error: 'Sequence not found.' }, { status: 404 })
  if (sequence.status !== 'active') return NextResponse.json({ error: 'Activate the sequence before sending.' }, { status: 409 })
  if (sequence.workspace_id) {
    const readOnly = await billingWriteGuard(createServiceClient(), sequence.workspace_id)
    if (readOnly) return readOnly
  }
  try {
    return NextResponse.json(await processDueSequenceSteps(createServiceClient(), { sequenceId: id, userId: user.id }))
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : 'Unable to send sequence.' }, { status: 500 })
  }
}
