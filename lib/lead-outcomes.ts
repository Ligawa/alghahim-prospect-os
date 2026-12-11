/**
 * `lead_outcomes.probability` only exists once migration
 * 202612110001_phase2_sequences_deals_triage has applied. PR #33 shipped
 * code that selects the column in the dashboard, pipeline, forecast and
 * prospect-detail routes; on a database where the migration has not
 * applied yet, PostgREST rejects the select (PGRST204) — and because the
 * dashboard route fails the whole response on any one query error, the
 * entire dashboard, Contacts, Companies, Pipeline board and forecast all
 * go down with it (seen live 11 Dec 2026). It is the same failure shape
 * PR #32 fixed for the `workspaces.industry` column: one optional column
 * must never be able to take down a whole page.
 *
 * `withProbabilityFallback` makes the `probability` column optional: it
 * runs the `with` query first, and only when the database reports the
 * column missing does it run the `without` query (same query, no
 * `probability`). The per-deal override is used when the column exists;
 * otherwise the stage default applies (see `probabilityFor` in
 * lib/deals.ts), so the app behaves the same before and after the
 * migration lands. This code applies no migration and changes no data.
 *
 * The two queries are separate callbacks with literal select strings on
 * purpose: the type-level select parser cannot handle a conditional
 * column list (a ternary of two literals, or a plain `string`).
 */
import { normalizeDealStage } from '@/lib/deals'

export type OutcomeQueryError = { code?: string | null; message: string } | null

/** True when a Supabase/Postgres error means a column (or table) does not exist yet. */
export function isMissingColumnError(error: { code?: string | null } | null | undefined): boolean {
  if (!error?.code) return false
  return error.code === 'PGRST204' || error.code === '42703' || error.code === '42P01'
}

export async function withProbabilityFallback<T>(queries: {
  with: () => PromiseLike<{ data: T | null; error: OutcomeQueryError }>
  without: () => PromiseLike<{ data: T | null; error: OutcomeQueryError }>
}): Promise<{ data: T | null; error: OutcomeQueryError }> {
  const first = await queries.with()
  if (!first.error || !isMissingColumnError(first.error)) return first
  return queries.without()
}

/**
 * ID convention for `lead_outcomes` (11 Dec 2026 Phase 3 live test).
 *
 * Moving a prospect to Contacted failed live twice:
 *   1. from the board: null value in column "deal_value" violates
 *      not-null constraint — board moves send no deal value, and the
 *      code wrote `deal_value: null` into a NOT NULL column;
 *   2. from record detail with a value set: insert or update on table
 *      "lead_outcomes" violates foreign key constraint
 *      "lead_outcomes_lead_id_fk" — the code wrote `saved_leads.lead_id`
 *      (`leads.id`), which the FK rejects.
 *
 * `lead_outcomes` has no DDL in this repo (created outside the
 * migrations, like `contact_enrichment`, whose `lead_id` proved live to
 * be an FK to `saved_leads.id`). The same convention fits every live
 * observation here: stage moves always failed and the board always
 * showed every prospect in New, because no outcome row could ever be
 * written. `writeLeadOutcome` therefore tries `leads.id` first and, on
 * an FK violation (23503), retries with the saved row id — so it works
 * whichever table the FK targets, and readers normalise outcome rows
 * back to `leads.id` with `normaliseOutcomeLeadIds`. `deal_value` is
 * written as 0 when no value is set (0 already means "no value set"
 * everywhere it is read — see `hasDealValue` in lib/deals.ts).
 */

export type LeadOutcomeWrite = {
  /** `leads.id` (`saved_leads.lead_id`). */
  leadId: string
  /** `saved_leads.id` row id, when known. */
  savedLeadRowId?: string | null
  userId: string
  stage: string
  dealValue?: number | null
  probability?: number | null
  source?: string | null
  nextAction?: string | null
  nextActionAt?: string | null
  lostReason?: string | null
}

export type LeadOutcomeRow = {
  lead_id: string
  stage: string
  deal_value: number | null
  probability?: number | null
  source?: string | null
  next_action: string | null
  next_action_at: string | null
  updated_at: string
}

type OutcomeClient = {
  from: (table: string) => {
    upsert: (payload: Record<string, unknown>, options: { onConflict: string }) => {
      select: (columns: string) => {
        single: () => PromiseLike<{ data: LeadOutcomeRow | null; error: OutcomeQueryError }>
      }
    }
  }
}

export function isForeignKeyError(error: { code?: string | null } | null | undefined): boolean {
  return error?.code === '23503'
}

/** Candidate `lead_outcomes.lead_id` values, `leads.id` first. */
export function outcomeLeadIdCandidates(leadId: string, savedLeadRowId?: string | null): string[] {
  return [...new Set([leadId, savedLeadRowId].filter((value): value is string => Boolean(value)))]
}

/**
 * Upsert one outcome row, retrying with the saved row id when the FK
 * rejects `leads.id`, and without `probability` when that column does
 * not exist yet. Never writes a null `deal_value`.
 */
export async function writeLeadOutcome(
  client: OutcomeClient,
  input: LeadOutcomeWrite,
): Promise<{ data: LeadOutcomeRow | null; error: OutcomeQueryError; usedLeadId: string | null }> {
  const candidates = outcomeLeadIdCandidates(input.leadId, input.savedLeadRowId)
  let lastError: OutcomeQueryError = null
  for (const candidate of candidates) {
    const base = {
      lead_id: candidate,
      user_id: input.userId,
      stage: normalizeDealStage(input.stage) ?? input.stage,
      deal_value: input.dealValue ?? 0,
      source: input.source ?? null,
      next_action: input.nextAction ?? null,
      next_action_at: input.nextActionAt ?? null,
      lost_reason: input.lostReason ?? null,
      updated_at: new Date().toISOString(),
    }
    const result = await withProbabilityFallback<LeadOutcomeRow>({
      with: () => client.from('lead_outcomes')
        .upsert({ ...base, probability: input.probability ?? null }, { onConflict: 'lead_id,user_id' })
        .select('lead_id, stage, deal_value, probability, source, next_action, next_action_at, updated_at')
        .single(),
      without: () => client.from('lead_outcomes')
        .upsert(base, { onConflict: 'lead_id,user_id' })
        .select('lead_id, stage, deal_value, source, next_action, next_action_at, updated_at')
        .single(),
    })
    if (!result.error) return { data: result.data, error: null, usedLeadId: candidate }
    lastError = result.error
    if (!isForeignKeyError(result.error)) break
  }
  return { data: null, error: lastError, usedLeadId: null }
}

/**
 * Map outcome rows keyed by `saved_leads.id` back to `leads.id`, so
 * board/forecast joins (which key by `saved_leads.lead_id`) match
 * whichever convention the row was written under.
 */
export function normaliseOutcomeLeadIds<T extends { lead_id: string }>(
  outcomes: T[],
  savedRows: { id: string; lead_id: string }[],
): T[] {
  const leadIdByRowId = new Map(savedRows.map((row) => [row.id, row.lead_id]))
  return outcomes.map((outcome) => {
    const leadId = leadIdByRowId.get(outcome.lead_id)
    return leadId && leadId !== outcome.lead_id ? { ...outcome, lead_id: leadId } : outcome
  })
}
