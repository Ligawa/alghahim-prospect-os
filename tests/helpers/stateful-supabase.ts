import type { SupabaseClient } from '@supabase/supabase-js'

/**
 * A small stateful Supabase fake for Phase 3 booking/form tests: rows
 * actually persist across calls, eq/contains/gte filters apply, upserts
 * match on the conflict columns, and the meeting_bookings partial
 * unique index (one live booking per page slot) is emulated with a
 * 23505 error. The shared fake-supabase helper returns canned rows,
 * which cannot prove double-booking refusal or dedupe.
 */

export type Row = Record<string, unknown>

let sequence = 0

export function statefulSupabase(seed: Record<string, Row[]> = {}) {
  const tables: Record<string, Row[]> = {}
  for (const [table, rows] of Object.entries(seed)) tables[table] = rows.map((row) => ({ ...row }))

  function rowsOf(table: string): Row[] {
    tables[table] ??= []
    return tables[table]
  }

  function builder(table: string) {
    const filters: ((row: Row) => boolean)[] = []
    let op: 'select' | 'insert' | 'update' | 'upsert' | 'delete' = 'select'
    let payload: Row | Row[] | null = null
    let conflictColumns: string[] = []
    let headCount = false
    let limitCount: number | null = null

    const matches = (row: Row) => filters.every((filter) => filter(row))

    function execute(): { data: unknown; count: number; error: { code: string; message: string } | null } {
      const rows = rowsOf(table)
      if (op === 'insert' || op === 'upsert') {
        const incoming = (Array.isArray(payload) ? payload : [payload ?? {}]) as Row[]
        const written: Row[] = []
        for (const item of incoming) {
          if (table === 'meeting_bookings' && item.status === 'booked') {
            const clash = rows.some((row) =>
              row.page_id === item.page_id &&
              row.meeting_date === item.meeting_date &&
              String(row.meeting_time).slice(0, 5) === String(item.meeting_time).slice(0, 5) &&
              row.status === 'booked')
            if (clash) {
              return { data: null, count: 0, error: { code: '23505', message: 'duplicate key value violates unique constraint "meeting_bookings_page_slot_booked_idx"' } }
            }
          }
          if (op === 'upsert' && conflictColumns.length) {
            const existing = rows.find((row) => conflictColumns.every((column) => row[column] === item[column]))
            if (existing) {
              Object.assign(existing, item)
              written.push(existing)
              continue
            }
          }
          const row: Row = {
            id: `row-${++sequence}`,
            created_at: new Date().toISOString(),
            ...(table === 'meeting_bookings' ? { ics_token: `token-${sequence}` } : {}),
            ...item,
          }
          rows.push(row)
          written.push(row)
        }
        return { data: written, count: written.length, error: null }
      }
      if (op === 'update') {
        const updated = rows.filter(matches)
        for (const row of updated) Object.assign(row, payload)
        return { data: updated, count: updated.length, error: null }
      }
      if (op === 'delete') {
        const kept = rows.filter((row) => !matches(row))
        const removed = rows.length - kept.length
        tables[table] = kept
        return { data: [], count: removed, error: null }
      }
      const selected = rows.filter(matches)
      const limited = limitCount === null ? selected : selected.slice(0, limitCount)
      return { data: headCount ? null : limited, count: selected.length, error: null }
    }

    const chain: Record<string, unknown> = {}
    chain.select = (_columns?: string, options?: { count?: string; head?: boolean }) => {
      if (options?.head) headCount = true
      return chain
    }
    chain.eq = (column: string, value: unknown) => { filters.push((row) => row[column] === value); return chain }
    chain.neq = (column: string, value: unknown) => { filters.push((row) => row[column] !== value); return chain }
    chain.in = (column: string, values: unknown[]) => { filters.push((row) => values.includes(row[column])); return chain }
    chain.gte = (column: string, value: string) => { filters.push((row) => String(row[column] ?? '') >= value); return chain }
    chain.lte = (column: string, value: string) => { filters.push((row) => String(row[column] ?? '') <= value); return chain }
    chain.lt = (column: string, value: string) => { filters.push((row) => String(row[column] ?? '') < value); return chain }
    chain.gt = (column: string, value: string) => { filters.push((row) => String(row[column] ?? '') > value); return chain }
    chain.is = (column: string, value: unknown) => { filters.push((row) => (row[column] ?? null) === value); return chain }
    chain.not = () => chain
    chain.or = () => chain
    chain.contains = (column: string, values: unknown[]) => {
      filters.push((row) => Array.isArray(row[column]) && values.every((value) => (row[column] as unknown[]).includes(value)))
      return chain
    }
    chain.order = () => chain
    chain.limit = (count: number) => { limitCount = count; return chain }
    chain.range = () => chain
    chain.insert = (value: Row | Row[]) => { op = 'insert'; payload = value; return chain }
    chain.update = (value: Row) => { op = 'update'; payload = value; return chain }
    chain.upsert = (value: Row | Row[], options?: { onConflict?: string }) => {
      op = 'upsert'
      payload = value
      conflictColumns = options?.onConflict?.split(',').map((column) => column.trim()) ?? []
      return chain
    }
    chain.delete = () => { op = 'delete'; return chain }
    chain.maybeSingle = () => {
      const result = execute()
      const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data
      return Promise.resolve({ data, error: result.error })
    }
    chain.single = () => {
      const result = execute()
      const data = Array.isArray(result.data) ? result.data[0] ?? null : result.data
      return Promise.resolve({ data, error: result.error ?? (data ? null : { code: 'PGRST116', message: 'no rows' }) })
    }
    chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) =>
      Promise.resolve(execute()).then(resolve, reject)
    return chain
  }

  const client = { from: (table: string) => builder(table) } as unknown as SupabaseClient
  return { client, tables, rows: (table: string) => rowsOf(table) }
}
