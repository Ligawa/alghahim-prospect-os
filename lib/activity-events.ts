import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * Activity timeline events (`activity_events`) — the table behind the
 * dashboard "Recent activity" panel, the activity-by-day chart and each
 * prospect's timeline.
 *
 * Why the chart stayed at 0 (11 Dec 2026, two rounds):
 * Round 1: most everyday actions never wrote to this table, and the
 * one writer that did ignored its error. Writers were added for
 * contact saves, enrolments, sequence sends/tasks, stage moves,
 * bookings and forms, all through the service client.
 * Round 2 (PR #42) assumed the inserts were FK-rejected because
 * `activity_events.lead_id` targets `saved_leads.id` (the proven
 * convention for `contact_enrichment` / `lead_outcomes`) and retried
 * keyed by the saved row id on a 23503. Live retest after that deploy:
 * stage move, workflow task, contact re-save and booking all
 * succeeded, yet the chart and the record timeline still showed
 * nothing. Every writer passes `leads.id` plus `details.actor_id`,
 * and the dashboard reads by actor as well as by saved prospect — so
 * had any row landed with a timestamp, the chart would have counted
 * it. The inserts are therefore being rejected (or landing with a
 * null `created_at`, which the chart window excludes) for a reason
 * other than the FK convention PR #42 handled.
 *
 * The table was created outside the migrations (v0 era, Aug 2026;
 * no DDL in repo history), so its live shape — check constraints on
 * `event_type`, NOT NULL columns such as `user_id`/`workspace_id`, a
 * `created_at` default, grants to `service_role` — cannot be verified
 * from code. The writer below is therefore adaptive: it reads each
 * rejection and retries with the shape the error asks for (saved-row
 * id on FK/invalid-uuid, fill `user_id`/`workspace_id` on NOT NULL,
 * drop a column the table does not have, preserve the original
 * event type in details if a check constraint rejects it), sets
 * `created_at` explicitly, and returns the outcome instead of
 * swallowing it. Migration 202612110003 (file only until Wilson
 * approves applying it) normalises the table so none of this
 * adaptation is needed; the writer stays correct either way.
 *
 * Conventions:
 * - Callers pass `lead_id` as `leads.id` (and `savedLeadRowId` when
 *   they already know it). Reads scope by saved prospects (both id
 *   conventions) plus the actor's own events.
 * - `details.summary` is the human line the timeline renders;
 *   `details.actor_id` is the user who caused the event.
 * - Recording never throws and never fails the user's action, but a
 *   failure is returned and logged with the database error — routes
 *   surface it as a warning instead of hiding it.
 */

export type ActivityEventInput = {
  /** `leads.id` the event belongs to. */
  leadId: string
  eventType: string
  summary: string
  actorId?: string | null
  workspaceId?: string | null
  /** `saved_leads.id` when the caller already resolved it. */
  savedLeadRowId?: string | null
  details?: Record<string, unknown>
  /** Override for tests/backfill; defaults to now. */
  createdAt?: string
}

export type ActivityRecordResult = {
  recorded: boolean
  attempts: number
  error?: { code?: string; message: string; details?: string; hint?: string }
}

type ActivityClient = Pick<SupabaseClient, 'from'>

type DbError = { code?: string; message?: string; details?: string; hint?: string }

function toRow(input: ActivityEventInput, leadId: string) {
  return {
    lead_id: leadId,
    event_type: input.eventType,
    details: {
      ...(input.details ?? {}),
      summary: input.summary,
      ...(input.actorId ? { actor_id: input.actorId } : {}),
    },
    created_at: input.createdAt ?? new Date().toISOString(),
  } as Record<string, unknown>
}

/** Column named by a Postgres/PostgREST error, when it names one. */
function errorColumn(error: DbError): string | null {
  const text = `${error.message ?? ''} ${error.details ?? ''} ${error.hint ?? ''}`
  const patterns = [
    /null value in column "([a-z_]+)"/i,
    /column "?([a-z_]+)"? of relation/i,
    /could not find the '([a-z_]+)' column/i,
    /column activity_events\.([a-z_]+) does not exist/i,
    /column "([a-z_]+)" does not exist/i,
  ]
  for (const pattern of patterns) {
    const match = text.match(pattern)
    if (match) return match[1]
  }
  return null
}

async function resolveSavedRowId(client: ActivityClient, input: ActivityEventInput): Promise<string | null> {
  if (input.savedLeadRowId) return input.savedLeadRowId
  try {
    let query = client.from('saved_leads').select('id').eq('lead_id', input.leadId)
    if (input.actorId) query = query.eq('user_id', input.actorId)
    const { data } = await query.limit(1).maybeSingle()
    return (data as { id?: string } | null)?.id ?? null
  } catch {
    return null
  }
}

const MAX_ATTEMPTS = 7

/**
 * Record one timeline event, adapting the row shape to whatever the
 * live table rejects. Never throws; the result says whether it landed.
 */
export async function recordActivityEvent(
  client: ActivityClient,
  input: ActivityEventInput,
): Promise<ActivityRecordResult> {
  if (!input.leadId) return { recorded: false, attempts: 0, error: { message: 'No lead id for activity event.' } }
  const row = toRow(input, input.leadId)
  let lastError: DbError = { message: 'Activity recording did not run.' }
  let triedSavedRowId = false
  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let error: DbError | null = null
    try {
      const result = await client.from('activity_events').insert([{ ...row }])
      error = (result.error as DbError | null) ?? null
    } catch (reason) {
      error = { message: reason instanceof Error ? reason.message : String(reason) }
    }
    if (!error) return { recorded: true, attempts: attempt }
    lastError = error
    const code = error.code ?? ''
    const column = errorColumn(error)

    // FK rejection or a uuid lead_id column fed a place id: key the
    // event by the saved row id instead (the contact_enrichment /
    // lead_outcomes convention), once.
    if ((code === '23503' || code === '22P02') && !triedSavedRowId) {
      triedSavedRowId = true
      const savedRowId = await resolveSavedRowId(client, input)
      if (savedRowId && savedRowId !== row.lead_id) {
        row.lead_id = savedRowId
        continue
      }
      break
    }
    // A NOT NULL column the row does not fill: fill the ones we know.
    if (code === '23502' && column) {
      if (column === 'user_id' && input.actorId && row.user_id == null) { row.user_id = input.actorId; continue }
      if (column === 'workspace_id' && input.workspaceId && row.workspace_id == null) { row.workspace_id = input.workspaceId; continue }
      if (column === 'created_at' && row.created_at == null) { row.created_at = new Date().toISOString(); continue }
      if (column === 'details' && row.details == null) { row.details = { summary: input.summary }; continue }
      break
    }
    // A column the live table does not have: drop it and retry.
    if ((code === '42703' || code === 'PGRST204') && column && column in row) {
      delete row[column]
      continue
    }
    // A check constraint rejecting the event type (the table predates
    // most current types): keep the original in details and retry
    // under a generic type. Migration 202612110003 drops the
    // constraint so this path disappears once applied.
    if (code === '23514' && row.event_type !== 'note') {
      const details = (row.details ?? {}) as Record<string, unknown>
      row.details = { ...details, original_event_type: row.event_type }
      row.event_type = 'note'
      continue
    }
    break
  }
  const failure = {
    code: lastError.code,
    message: lastError.message ?? 'Activity recording failed.',
    details: lastError.details,
    hint: lastError.hint,
  }
  console.error('[activity] recording failed', { eventType: input.eventType, leadId: input.leadId, ...failure })
  return { recorded: false, attempts: MAX_ATTEMPTS, error: failure }
}

/**
 * Record timeline events. Tries one batch insert first; if the batch
 * is rejected, falls back to the adaptive per-event writer so one
 * bad row cannot block the rest. Never throws.
 */
export async function recordActivityEvents(
  client: ActivityClient,
  inputs: ActivityEventInput[],
): Promise<ActivityRecordResult> {
  const usable = inputs.filter((input) => input.leadId)
  if (!usable.length) return { recorded: true, attempts: 0 }
  if (usable.length === 1) return recordActivityEvent(client, usable[0])
  try {
    const { error } = await client.from('activity_events').insert(usable.map((input) => toRow(input, input.leadId)))
    if (!error) return { recorded: true, attempts: 1 }
    console.error('[activity] batch recording rejected, retrying per event', error)
  } catch (reason) {
    console.error('[activity] batch recording rejected, retrying per event', reason)
  }
  let recorded = true
  let lastFailure: ActivityRecordResult | undefined
  for (const input of usable) {
    const result = await recordActivityEvent(client, input)
    if (!result.recorded) { recorded = false; lastFailure = result }
  }
  return { recorded, attempts: usable.length, error: lastFailure?.error }
}

/** Warning text routes return when a timeline write did not land. */
export function activityWarning(result: ActivityRecordResult): string | undefined {
  if (result.recorded) return undefined
  const code = result.error?.code ? ` (${result.error.code})` : ''
  return `The action succeeded, but its activity timeline event could not be recorded${code}. The activity chart may not count it.`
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
