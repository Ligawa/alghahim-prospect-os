/**
 * UUID shape check for lead / workspace ids.
 *
 * Prospect ids come in two shapes: database UUIDs (a saved prospect's
 * `lead_id`, a workspace id) and search-result place ids (an East Africa
 * dataset row's `east-africa:<dataset_key>`, a Google place id). Postgres
 * rejects a non-UUID literal compared against a uuid column with error
 * 22P02 ("invalid input syntax for type uuid"), so every query that
 * compares an id against a uuid-typed column must check the shape first
 * and fall back to the text `place_id` column instead. Never pass a
 * non-UUID id to a uuid column.
 */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value)
}
