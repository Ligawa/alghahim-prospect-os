import { NextResponse } from 'next/server'
import { createServerClient } from '@/lib/supabase/server'

export async function POST(request: Request) {
  try {
    const body = await request.json()
    const supabase = await createServerClient()
    const { data: { user } } = await supabase.auth.getUser()
    if (!user) return NextResponse.json({ error: 'Sign in to create follow-up tasks.' }, { status: 401 })
    const { leadId, title, description, dueAt, priority = 'medium' } = body
    if (!leadId || !title) return NextResponse.json({ error: 'Lead and task title are required.' }, { status: 400 })
    const { data: saved } = await supabase.from('saved_leads').select('lead_id').eq('user_id', user.id).eq('lead_id', leadId).maybeSingle()
    if (!saved) return NextResponse.json({ error: 'Save this prospect before scheduling a follow-up.' }, { status: 403 })
    const { data, error } = await supabase.from('tasks').insert({ lead_id: leadId, title, description: description || null, due_at: dueAt || null, priority, status: 'todo', created_by: user.id, assigned_to: user.id }).select('id, title, status, priority, due_at, lead_id').single()
    if (error) throw error
    return NextResponse.json({ task: data })
  } catch (error) {
    console.error('[v0] follow-up task failed', error)
    return NextResponse.json({ error: 'Unable to create this follow-up task.' }, { status: 500 })
  }
}
