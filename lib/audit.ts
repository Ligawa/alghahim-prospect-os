import type { SupabaseClient } from '@supabase/supabase-js'

type AuditClient = SupabaseClient

export async function recordAdminAuditLog(
  client: AuditClient,
  input: { actorEmail: string; action: string; workspaceId?: string | null; detail?: string; metadata?: Record<string, unknown> },
) {
  try {
    const { error } = await client.from('admin_audit_log').insert({
      actor_email: input.actorEmail.trim().toLowerCase(),
      workspace_id: input.workspaceId ?? null,
      action: input.action,
      detail: input.detail ?? null,
      metadata: input.metadata ?? {},
    })
    if (error) console.error('[admin-audit] audit log failed', { action: input.action, error: error.message })
  } catch (error) {
    console.error('[admin-audit] audit logger failed', { action: input.action, error })
  }
}

export async function recordAuditEvent(client: AuditClient, input: { actorId: string; eventType: string; workspaceId?: string | null; metadata?: Record<string, unknown> }) {
  try {
    const { error } = await client.from('workspace_audit_events').insert({
      actor_id: input.actorId,
      workspace_id: input.workspaceId ?? null,
      event_type: input.eventType,
      metadata: input.metadata ?? {},
    })
    if (error) console.error('[v0] audit event failed', { eventType: input.eventType, error: error.message })
  } catch (error) {
    console.error('[v0] audit logger failed', { eventType: input.eventType, error })
  }
}
