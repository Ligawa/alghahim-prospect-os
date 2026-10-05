import { createServerClient } from '@/lib/supabase/server'

export async function GET() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return Response.json({ error: 'Unauthorized' }, { status: 401 })

  const [tasks, leads, campaigns, outcomes] = await Promise.all([
    supabase.from('tasks').select('id, due_at, status').or(`assigned_to.eq.${user.id},created_by.eq.${user.id}`).not('status', 'in', '(done,completed)').limit(100),
    supabase.from('saved_leads').select('id, status').eq('user_id', user.id).limit(100),
    supabase.from('campaigns').select('id, status').eq('user_id', user.id).limit(100),
    supabase.from('lead_outcomes').select('stage').eq('user_id', user.id).limit(100),
  ])
  const error = [tasks, leads, campaigns, outcomes].find(result => result.error)?.error
  if (error) return Response.json({ error: 'Unable to load assistant suggestions.' }, { status: 500 })

  const now = Date.now()
  const overdue = (tasks.data ?? []).filter(task => task.due_at && new Date(task.due_at).getTime() < now).length
  const openTasks = tasks.data?.length ?? 0
  const activeLeads = (leads.data ?? []).filter(lead => lead.status !== 'archived').length
  const activeCampaigns = (campaigns.data ?? []).filter(campaign => campaign.status === 'active').length
  const qualified = (outcomes.data ?? []).filter(outcome => ['qualified', 'proposal', 'won'].includes(outcome.stage)).length
  const suggestions = [
    overdue > 0 ? `Show my ${overdue} overdue task${overdue === 1 ? '' : 's'} and recommend what to do first.` : null,
    qualified > 0 ? `Which of my ${qualified} qualified opportunities needs attention next?` : null,
    activeCampaigns > 0 ? `Review my ${activeCampaigns} active campaign${activeCampaigns === 1 ? '' : 's'} and identify risks.` : null,
    openTasks > 0 ? `Help me prioritize my ${openTasks} open task${openTasks === 1 ? '' : 's'}.` : null,
    activeLeads > 0 ? `Find the best next action for my ${activeLeads} active prospect${activeLeads === 1 ? '' : 's'}.` : null,
    'What should I improve in my revenue pipeline based on the current workspace?'
  ].filter(Boolean).slice(0, 3)

  return Response.json({ suggestions })
}
