import type { SupabaseClient } from '@supabase/supabase-js'

export type Write = { table: string; op: 'insert' | 'update' | 'upsert' | 'delete'; payload: unknown }

type TableData = { rows?: unknown[]; count?: number }

export function fakeSupabase(tables: Record<string, TableData> = {}) {
  const writes: Write[] = []

  function builder(table: string) {
    const config = tables[table] ?? {}
    const rows = config.rows ?? []
    const result = () => ({ data: rows, count: config.count ?? rows.length, error: null })
    const chain: Record<string, unknown> = {}
    for (const method of ['select', 'eq', 'neq', 'in', 'gte', 'lte', 'gt', 'lt', 'order', 'limit', 'or', 'not', 'is', 'range', 'ilike', 'contains']) chain[method] = () => chain
    for (const op of ['insert', 'update', 'upsert'] as const) {
      chain[op] = (payload: unknown) => {
        writes.push({ table, op, payload })
        // Simulate the billing_webhook_events primary key so replay
        // (claim-first insert) tests see a duplicate-key error.
        const key = (payload as { event_key?: string } | null)?.event_key
        if (op === 'insert' && key && rows.some((row) => (row as { event_key?: string }).event_key === key)) {
          chain.then = (resolve: (value: unknown) => unknown) => Promise.resolve({ data: null, error: { message: 'duplicate key' } }).then(resolve)
        }
        return chain
      }
    }
    chain.delete = () => {
      writes.push({ table, op: 'delete', payload: null })
      return chain
    }
    chain.maybeSingle = () => Promise.resolve({ data: rows[0] ?? null, error: null })
    chain.single = () => Promise.resolve({ data: rows[0] ?? null, error: null })
    chain.then = (resolve: (value: unknown) => unknown, reject?: (reason: unknown) => unknown) => Promise.resolve(result()).then(resolve, reject)
    return chain
  }

  const client = {
    from: (table: string) => builder(table),
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === 'claim_due_enrollment') return { data: true, error: null }
      if (fn === 'claim_usage') return { data: { allowed: true, used: Number(args.p_quantity ?? 1) }, error: null }
      return { data: null, error: { message: `unknown rpc ${fn}` } }
    },
  } as unknown as SupabaseClient
  return { client, writes, writesTo: (table: string, op?: Write['op']) => writes.filter((write) => write.table === table && (!op || write.op === op)) }
}
