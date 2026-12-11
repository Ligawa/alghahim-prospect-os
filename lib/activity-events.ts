import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Activity timeline events (`activity_events`) — the table behind the
 * dashboard "Recent activity" panel, the activity-by-day chart and each
 * prospect's timeline.
 *
 * Root cause of the empty chart (11 Dec 2026): the chart read this
 * table, but most everyday actions never wrote to it. Contact saves,
 * sequence enrolments, sequence email sends and sequence task steps
 * wrote only to their own tables (`contact_enrichment`,
 * `sequence_enrollments`, `sequence_events`/`email_events`, `tasks`),
 * so a busy day produced no timeline rows at all. The one relevant
 * writer that did exist (prospect save) inserted through the user
 * client and ignored the error, so an RLS refusal would be silent —
 * the same user-client write failure already proven live for
 * `contact_enrichment` (see lib/contact-enrichment.ts). Every Phase 3
 * writer (booking pages, forms, live chat, pipeline) already uses the
 * service client for this table; new writers must do the same, after
 * the caller's own authorisation checks.
 *
 * Conventions:
 * - Callers pass `lead_id` as `leads.id`. Live evidence (Phase 3 test,
 *   11 Dec 2026) shows those inserts are rejected: the chart stayed at
 *   0 even for the test's own form submission and booking, whose
 *   writers set `details.actor_id` and would have matched the read
 *   scope had the rows landed. Like `contact_enrichment` and
 *   `lead_outcomes` (also created outside the migrations), the
 *   `activity_events.lead_id` FK evidently targets `saved_leads.id`.
 *   `recordActivityEvents` therefore retries an FK-rejected insert
 *   with the saved row id resolved from `leads.id`, and
 *   `loadRecentActivity` reads by both ids — correct under either
 *   convention, with no migration.
 * - No writer sets a workspace/user column (none is proven to exist),
 *   so the actor goes in `details.actor_id` and reads scope by the
 *   user's saved prospects plus their own actor events.
 * - `details.summary` is the human line the timeline renders.
 * - Recording is best-effort: a failed timeline write is logged and
 *   must never fail the action the user actually took.
 */

export type ActivityEventInput = {
  /** `leads.id` the event belongs to. */
  leadId: string
  eventType: string
  summary: string
  actorId?: string | null
  details?: Record<string, unknown>
}

type ActivityClient = Pick<SupabaseClient, 'from'>

function toRow(input: ActivityEventInput) {
  return {
    lead_id: input.leadId,
    event_type: input.eventType,
    details: {
      ...(input.details ?? {}),
      summary: input.summary,
      ...(input.actorId ? { actor_id: input.actorId } : {}),
    },
  }
}

/** Record one timeline event. Never throws. */
export async function recordActivityEvent(client: ActivityClient, input: ActivityEventInput): Promise<void> {
  await recordActivityEvents(client, [input])
}

/** Record timeline events in one insert. Never throws. */
export async function recordActivityEvents(client: ActivityClient, inputs: ActivityEventInput[]): Promise<void> {
  const usable = inputs.filter((input) => input.leadId)
  if (!usable.length) return
  try {
    const { error } = await client.from('activity_events').insert(usable.map(toRow))
    if (!error) return
    if (error.code !== '23503') {
      console.error('[activity] recording failed', error)
      return
    }
    // FK rejected `leads.id`: retry each event keyed by the saved row
    // id (`saved_leads.id`), resolved from the lead id and, when the
    // actor is known, scoped to that user's saved prospect.
    for (const input of usable) {
      try {
        let query = client.from('saved_leads').select('id').eq('lead_id', input.leadId)
        if (input.actorId) query = query.eq('user_id', input.actorId)
        const { data: saved } = await query.limit(1).maybeSingle()
        const savedRowId = (saved as { id?: string } | null)?.id
        if (!savedRowId || savedRowId === input.leadId) {
          console.error('[activity] recording failed, no saved row to key by', error)
          continue
        }
        const { error: retryError } = await client.from('activity_events').insert([toRow({ ...input, leadId: savedRowId })])
        if (retryError) console.error('[activity] recording failed', retryError)
      } catch (reason) {
        console.error('[activity] recording failed', reason)
      }
    }
  } catch (reason) {
    console.error('[activity] recording failed', reason)
  }
}

export type ActivityRow = {
  id: string
  event_type: string
  details: Record<string, unknown> | null
  created_at: string
}

/** Days shown by the dashboard activity chart, today included. */
export const ACTIVITY_CHART_DAYS = 7

const NAIROBI_DAY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Africa/Nairobi',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

const NAIROBI_WEEKDAY = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Africa/Nairobi',
  weekday: 'short',
})

/** Calendar day in Africa/Nairobi as `YYYY-MM-DD`; null when invalid. */
export function nairobiDayKey(value: string | Date): string | null {
  const date = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return NAIROBI_DAY.format(date)
}

/**
 * Start of the chart window: midnight Africa/Nairobi, `days - 1` days
 * before today. Nairobi is UTC+3 year-round (no daylight saving), so
 * the Nairobi date parts convert back to UTC by subtracting 3 hours.
 */
export function activityWindowStart(now: Date, days = ACTIVITY_CHART_DAYS): Date {
  const todayKey = NAIROBI_DAY.format(now)
  const [year, month, day] = todayKey.split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day - (days - 1)) - 3 * 60 * 60 * 1000)
}

export type ActivityDay = {
  /** Africa/Nairobi calendar day, `YYYY-MM-DD`. */
  dayKey: string
  /** Short weekday label for that Nairobi day, e.g. `Fri`. */
  label: string
  count: number
}

/**
 * Bucket events into the last `days` Africa/Nairobi calendar days,
 * oldest first, today last. Events outside the window (or with an
 * unparseable timestamp) are dropped. Bucketing by Nairobi day — not
 * the viewer's browser timezone and not UTC — so an event at 00:30
 * EAT counts on the day Wilson experienced, not the previous UTC day.
 */
export function activityByDay(
  events: { created_at: string }[],
  now: Date,
  days = ACTIVITY_CHART_DAYS,
): ActivityDay[] {
  const start = activityWindowStart(now, days)
  const series: ActivityDay[] = Array.from({ length: days }, (_, index) => {
    // Midday UTC of each window day is safely inside that Nairobi day.
    const midday = new Date(start.getTime() + index * 86400000 + 12 * 60 * 60 * 1000)
    return { dayKey: NAIROBI_DAY.format(midday), label: NAIROBI_WEEKDAY.format(midday), count: 0 }
  })
  const byKey = new Map(series.map((day) => [day.dayKey, day]))
  for (const event of events) {
    const key = nairobiDayKey(event.created_at)
    const day = key ? byKey.get(key) : undefined
    if (day) day.count++
  }
  return series
}

const LEAD_ID_CHUNK = 200
const ACTIVITY_LIMIT = 1000

/**
 * Load the activity the dashboard chart and "Recent activity" panel
 * show: events from the chart window on prospects this user has saved,
 * plus events this user personally caused (`details.actor_id`).
 *
 * This replaces an unscoped user-client query (`order by created_at
 * desc limit 12`, no user/workspace/lead filter) whose result depended
 * entirely on whatever RLS allowed — and which capped the chart at the
 * latest 12 events however busy the week was. Reads go through the
 * service client with explicit scoping, the same pattern the contact
 * and sequence code uses after authorisation. Throws on a database
 * error so the caller can fail the dashboard honestly.
 */
export async function loadRecentActivity(
  client: ActivityClient,
  input: { userId: string; savedLeadIds: string[]; savedLeadRowIds?: string[]; now?: Date; days?: number },
): Promise<ActivityRow[]> {
  const since = activityWindowStart(input.now ?? new Date(), input.days ?? ACTIVITY_CHART_DAYS).toISOString()
  const select = 'id, event_type, details, created_at'
  const queries = [
    client.from('activity_events').select(select)
      .eq('details->>actor_id', input.userId)
      .gte('created_at', since)
      .order('created_at', { ascending: false })
      .limit(ACTIVITY_LIMIT),
  ]
  const leadIds = [...new Set([...input.savedLeadIds, ...(input.savedLeadRowIds ?? [])].filter(Boolean))]
  for (let index = 0; index < leadIds.length; index += LEAD_ID_CHUNK) {
    queries.push(
      client.from('activity_events').select(select)
        .in('lead_id', leadIds.slice(index, index + LEAD_ID_CHUNK))
        .gte('created_at', since)
        .order('created_at', { ascending: false })
        .limit(ACTIVITY_LIMIT),
    )
  }
  const results = await Promise.all(queries)
  const byId = new Map<string, ActivityRow>()
  for (const result of results) {
    if (result.error) throw result.error
    for (const row of (result.data ?? []) as ActivityRow[]) byId.set(row.id, row)
  }
  return [...byId.values()]
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
    .slice(0, ACTIVITY_LIMIT)
}
