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
