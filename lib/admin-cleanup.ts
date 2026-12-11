/**
 * Verified TEST-archive updates (Wilson, 11 Dec 2026).
 * The cleanup route previously ignored update errors and reported the
 * number of rows it attempted, so Admin showed "tasksCompleted 19"
 * while the preview stayed at 19. Every archive update now verifies
 * the rows actually changed (.select) and retries with progressively
 * smaller patches when a column/constraint rejects the full patch
 * (e.g. a missing completed_at column or a status check constraint
 * that only allows 'done').
 */
export type ArchiveUpdateResult = { count: number; error: string | null }

export async function verifiedArchiveUpdate(
  service: any,
  table: string,
  ids: string[],
  patches: Record<string, unknown>[],
): Promise<ArchiveUpdateResult> {
  if (!ids.length) return { count: 0, error: null }
  let lastError: string | null = null
  for (const patch of patches) {
    const { data, error } = await service.from(table).update(patch).in('id', ids).select('id')
    if (!error) return { count: (data ?? []).length, error: null }
    lastError = error.message ?? String(error)
  }
  return { count: 0, error: lastError }
}

export function isOpenTaskStatus(status: string | null | undefined): boolean {
  return !['completed', 'done', 'cancelled', 'canceled', 'archived'].includes(
    String(status ?? '').trim().toLowerCase(),
  )
}
