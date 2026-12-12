/** Activity timeline scoping (Security PR-E): an event is visible only
 *  if the actor is the user, a member of one of the user's workspaces,
 *  or the event is tagged with one of those workspaces. Previously any
 *  user who saved the same prospect saw every workspace's timeline. */
export type ActivityRow = { details?: unknown }
export function filterVisibleActivities<T extends ActivityRow>(
  rows: T[], userId: string, workspaceIds: Set<string>, memberIds: Set<string>,
): T[] {
  return rows.filter((row) => {
    const details = (row.details ?? {}) as { actor_id?: string; workspace_id?: string }
    if (details.actor_id && (details.actor_id === userId || memberIds.has(details.actor_id))) return true
    if (details.workspace_id && workspaceIds.has(details.workspace_id)) return true
    return false
  })
}
