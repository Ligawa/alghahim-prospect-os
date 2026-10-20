import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function GET(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  const taskId = new URL(request.url).searchParams.get('taskId')
  if (!user || !taskId) return NextResponse.json({ error: 'Sign in and provide a task.' }, { status: 400 })
  const { data, error } = await supabase.from('task_activities').select('id, activity_type, body, scheduled_for, completed_at, metadata, created_at, user_id').eq('task_id', taskId).order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ activities: data ?? [] })
}

export async function POST(request: Request) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Sign in required.' }, { status: 401 })
  const body = await request.json()
  if (!body.taskId || !body.activityType) return NextResponse.json({ error: 'Task and activity type are required.' }, { status: 400 })
  const { data, error } = await supabase.from('task_activities').insert({ task_id: body.taskId, user_id: user.id, activity_type: body.activityType, body: body.body || null, scheduled_for: body.scheduledFor || null, completed_at: body.completedAt || null, metadata: body.metadata || {} }).select('id, activity_type, body, scheduled_for, completed_at, metadata, created_at, user_id').single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ activity: data })
}
