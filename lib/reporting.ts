/**
 * Reporting & analytics aggregation (12 Dec 2026, Wilson: "the page is
 * not using real data"). Every figure here is computed from rows the
 * /api/analytics/reporting route fetched live for the workspace —
 * nothing is sample, static or estimated. Range-scoped figures use the
 * selected 7/30/90-day window; current-state figures (overdue tasks,
 * prospects needing a next step, pipeline by stage) are labelled as
 * current in the UI and are not windowed.
 */

export type ReportingTask = {
  lead_id: string | null
  status: string
  task_type: string | null
  due_at: string | null
  created_at: string | null
  completed_at: string | null
}
export type ReportingSaved = { id?: string; lead_id: string; created_at: string | null; archived_at?: string | null }
export type ReportingOutcome = { lead_id: string; stage: string; deal_value: number | null; next_action?: string | null; next_action_at?: string | null }
export type ReportingEvent = { event_type: string; created_at: string | null }

export type ReportingInput = {
  tasks: ReportingTask[]
  saved: ReportingSaved[]
  outcomes: ReportingOutcome[]
  drafts: { status: string; created_at: string | null }[]
  activity: ReportingEvent[]
  emailEvents: ReportingEvent[]
  bookings: { status: string; created_at: string | null; meeting_date: string | null }[] | null
  sequences: { status: string }[] | null
  sequenceEvents: ReportingEvent[] | null
  chats: { status: string; started_at: string | null }[] | null
}

const DONE = (status: string) => ['done', 'completed'].includes(status)
const inWindow = (stamp: string | null | undefined, cutoff: number) => {
  if (!stamp) return false
  const time = Date.parse(stamp)
  return Number.isFinite(time) && time >= cutoff
}
const countBy = (values: string[]) =>
  Object.entries(values.reduce<Record<string, number>>((counts, value) => {
    counts[value] = (counts[value] ?? 0) + 1
    return counts
  }, {})).sort((a, b) => b[1] - a[1]) as [string, number][]

export function summarizeReporting(input: ReportingInput, rangeDays: number, now = new Date()) {
  const cutoff = now.getTime() - rangeDays * 86400000
  const saved = input.saved.filter((row) => !row.archived_at)

  const tasksCreated = input.tasks.filter((task) => inWindow(task.created_at, cutoff))
  const tasksCompleted = input.tasks.filter(
    (task) => DONE(task.status) && inWindow(task.completed_at ?? task.created_at, cutoff),
  )
  const overdueTasks = input.tasks.filter(
    (task) => !DONE(task.status) && task.due_at && Date.parse(task.due_at) < now.getTime(),
  ).length

  const openTaskLeadIds = new Set(
    input.tasks.filter((task) => !DONE(task.status) && task.lead_id).map((task) => task.lead_id as string),
  )
  // lead_outcomes.lead_id may hold the saved_leads row id instead of
  // leads.id (see lib/lead-outcomes); normalise like the dashboard
  // does, or every prospect defaults to New with no deal value.
  const leadIdBySavedRowId = new Map(saved.filter((s) => s.id).map((s) => [s.id as string, s.lead_id]))
  const outcomes = input.outcomes.map((outcome) => ({
    ...outcome,
    lead_id: leadIdBySavedRowId.get(outcome.lead_id) ?? outcome.lead_id,
  }))
  const outcomeByLead = new Map(outcomes.map((outcome) => [outcome.lead_id, outcome]))
  const noNextAction = saved.filter((prospect) => {
    const outcome = outcomeByLead.get(prospect.lead_id)
    return !outcome?.next_action?.trim() && !outcome?.next_action_at
  })
  const prospectsWithoutNextStep = noNextAction.filter(
    (prospect) => !openTaskLeadIds.has(prospect.lead_id),
  ).length
  // Reconciles with Triage: Triage counts every prospect with no next
  // action; this KPI excludes those who already have an open task.
  const prospectsWithOpenTaskNoNextAction = noNextAction.length - prospectsWithoutNextStep

  const activityInRange = input.activity.filter((event) => inWindow(event.created_at, cutoff))
  const emailInRange = input.emailEvents.filter((event) => inWindow(event.created_at, cutoff))
  const emailCounts = Object.fromEntries(countBy(emailInRange.map((event) => event.event_type)))

  const today = now.toISOString().slice(0, 10)
  const bookingsInRange = input.bookings?.filter((booking) => inWindow(booking.created_at, cutoff)) ?? null
  const chatsInRange = input.chats?.filter((chat) => inWindow(chat.started_at, cutoff)) ?? null
  const sequenceEventsInRange = input.sequenceEvents?.filter((event) => inWindow(event.created_at, cutoff)) ?? null

  return {
    rangeDays,
    generatedAt: now.toISOString(),
    metrics: {
      tasksCreated: tasksCreated.length,
      tasksCompleted: tasksCompleted.length,
      // Completion of work created in the window; honest 0 when none.
      completionRate: tasksCreated.length
        ? Math.round((tasksCreated.filter((task) => DONE(task.status)).length / tasksCreated.length) * 100)
        : 0,
      overdueTasks,
      outreachDrafts: input.drafts.filter(
        (draft) => draft.status === 'draft' && inWindow(draft.created_at, cutoff),
      ).length,
      prospectsSaved: saved.filter((prospect) => inWindow(prospect.created_at, cutoff)).length,
      savedProspects: saved.length,
      prospectsWithoutNextStep,
      prospectsWithOpenTaskNoNextAction,
      triageNoNextStep: noNextAction.length,
    },
    taskTypes: countBy(tasksCreated.map((task) => task.task_type || 'internal')),
    activityByType: countBy(activityInRange.map((event) => event.event_type)),
    activityInRange: activityInRange.length,
    emailCounts,
    bookings: bookingsInRange === null ? null : {
      inRange: bookingsInRange.length,
      byStatus: countBy(bookingsInRange.map((booking) => booking.status)),
      upcoming: (input.bookings ?? []).filter(
        (booking) => booking.status === 'booked' && booking.meeting_date && booking.meeting_date >= today,
      ).length,
    },
    sequences: input.sequences === null ? null : {
      total: input.sequences.length,
      byStatus: countBy(input.sequences.map((sequence) => sequence.status)),
      eventsInRange: sequenceEventsInRange?.length ?? 0,
      eventsByType: countBy((sequenceEventsInRange ?? []).map((event) => event.event_type)),
    },
    chats: chatsInRange === null ? null : {
      inRange: chatsInRange.length,
      byStatus: countBy(chatsInRange.map((chat) => chat.status)),
      openNow: (input.chats ?? []).filter((chat) => chat.status !== 'closed').length,
    },
    // Population for PipelineAnalytics stage math — same saved
    // prospects and outcomes, so stage counts tally with the board.
    contacts: saved.map((prospect) => ({ lead_id: prospect.lead_id })),
    outcomes: outcomes.map((outcome) => ({
      lead_id: outcome.lead_id,
      stage: outcome.stage,
      deal_value: outcome.deal_value,
    })),
    sources: {
      tasks: 'tasks for this workspace (created/completed in window; overdue is current)',
      prospects: 'saved_leads of workspace members, archived excluded',
      drafts: 'outreach_drafts of workspace members, status=draft, created in window',
      activity: 'activity_events for this workspace / its members, in window',
      email: 'email_events of workspace members, in window',
      bookings: 'meeting_bookings for this workspace (created in window; upcoming is current)',
      sequences: 'sequences for this workspace / its members + sequence_events in window',
      chats: 'live_chat_conversations for this workspace (started in window; open is current)',
      pipeline: 'saved_leads + lead_outcomes of workspace members (current stages)',
    },
  }
}

export type ReportingSummary = ReturnType<typeof summarizeReporting>
