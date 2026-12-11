import { notFound, redirect } from 'next/navigation'
import { TaskDetailPage } from '@/components/task-detail-page'
import { LandingPage } from '@/components/marketing/landing-page'
import { createServerClient } from '@/lib/supabase/server'

export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ret?: string }> }) {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser().catch(() => ({ data: { user: null } }))
  if (!user) return <LandingPage />
  const { id } = await params
  const { data: task, error } = await supabase.from('tasks').select('id, title, description, status, priority, due_at, assigned_to, lead_id, task_type, outcome, metadata, created_at').eq('id', id).or(`assigned_to.eq.${user.id},created_by.eq.${user.id}`).maybeSingle()
  if (error || !task) notFound()
  const { ret } = await searchParams
  return <TaskDetailPage task={task} returnNonce={ret} />
}
