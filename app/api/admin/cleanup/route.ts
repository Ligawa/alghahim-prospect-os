import { NextResponse } from 'next/server'
import { requireAdminApi } from '@/lib/admin-auth'
import { recordAdminAuditLog } from '@/lib/audit'
import { cleanDatasetRow, isTestRecord } from '@/lib/dataset-cleaning'
import { isOpenTaskStatus, verifiedArchiveUpdate } from '@/lib/admin-cleanup'
import { datasetCountsNeon } from '@/lib/dataset-db'

export const dynamic = 'force-dynamic'
export const maxDuration = 60

/**
 * Market-readiness cleanup tooling (Wilson, 11 Dec 2026): preview and
 * apply dataset cleaning + TEST-record archiving. Owner-admin only,
 * every run audited, nothing is ever deleted — TEST records are
 * archived/closed/paused and dataset rows are flagged.
 */
async function counts(service: any) {
  const [saved, tickets, tasks, bookings, sequences, campaigns, dataset] = await Promise.all([
    service.from('saved_leads').select('id, company, archived_at').limit(5000),
    service.from('crm_tickets').select('id, title, status').limit(1000),
    service.from('tasks').select('id, title, status').limit(5000),
    service.from('meeting_bookings').select('id, guest_name, guest_email, status').limit(1000),
    service.from('sequences').select('id, name, status').limit(500),
    service.from('campaigns').select('id, name, status').limit(500),
    datasetCountsNeon().then((c) => ({ count: c?.total ?? null })).catch(() => ({ count: null })) as Promise<{ count: number | null }>,
  ])
  return {
    testSavedProspects: (saved.data ?? []).filter((r: any) => !r.archived_at && isTestRecord(r.company)).length,
    testOpenTickets: (tickets.data ?? []).filter((r: any) => r.status !== 'resolved' && isTestRecord(r.title)).length,
    testOpenTasks: (tasks.data ?? []).filter((r: any) => isOpenTaskStatus(r.status) && isTestRecord(r.title)).length,
    testBookings: (bookings.data ?? []).filter((r: any) => r.status === 'booked' && isTestRecord(r.guest_name, r.guest_email)).length,
    testSequences: (sequences.data ?? []).filter((r: any) => r.status === 'active' && isTestRecord(r.name)).length,
    testCampaigns: (campaigns.data ?? []).filter((r: any) => r.status !== 'archived' && isTestRecord(r.name)).length,
    datasetBusinesses: dataset.count ?? (await service.from('imported_businesses').select('id', { count: 'exact', head: true })).count ?? 0,
  }
}

export async function GET() {
  const admin = await requireAdminApi('workspaces')
  if ('error' in admin) return admin.error
  return NextResponse.json({ preview: await counts(admin.service) })
}

export async function POST(request: Request) {
  const admin = await requireAdminApi('owner')
  if ('error' in admin) return admin.error
  if (admin.role !== 'owner') {
    return NextResponse.json({ error: 'Only the owner admin can run cleanup.' }, { status: 403 })
  }
  const body = await request.json().catch(() => ({})) as Record<string, unknown>
  const service = admin.service as any
  const now = new Date().toISOString()

  if (body.action === 'archive_test_records') {
    const result: Record<string, number> = {}
    const errors: string[] = []
    const run = async (key: string, table: string, rows: any[], patches: Record<string, unknown>[]) => {
      const outcome = await verifiedArchiveUpdate(service, table, rows.map((r: any) => r.id), patches)
      result[key] = outcome.count
      if (outcome.error) errors.push(`${table}: ${outcome.error}`)
      else if (outcome.count !== rows.length) errors.push(`${table}: updated ${outcome.count} of ${rows.length} TEST rows`)
    }

    const { data: saved } = await service.from('saved_leads')
      .select('id, company, archived_at').is('archived_at', null).limit(5000)
    await run('savedProspectsArchived', 'saved_leads',
      (saved ?? []).filter((r: any) => isTestRecord(r.company)),
      [{ archived_at: now, archived_reason: 'TEST record archived by admin cleanup (market readiness)', updated_at: now },
       { archived_at: now }])

    const { data: tickets } = await service.from('crm_tickets').select('id, title, status').neq('status', 'resolved').limit(1000)
    await run('ticketsResolved', 'crm_tickets',
      (tickets ?? []).filter((r: any) => isTestRecord(r.title)),
      [{ status: 'resolved', updated_at: now }, { status: 'resolved' }])

    const { data: tasks } = await service.from('tasks').select('id, title, status').limit(5000)
    await run('tasksCompleted', 'tasks',
      (tasks ?? []).filter((r: any) => isOpenTaskStatus(r.status) && isTestRecord(r.title)),
      [{ status: 'completed', completed_at: now, updated_at: now },
       { status: 'completed', completed_at: now },
       { status: 'completed' },
       { status: 'done' }])

    const { data: bookings } = await service.from('meeting_bookings')
      .select('id, guest_name, guest_email, status').eq('status', 'booked').limit(1000)
    await run('bookingsCancelled', 'meeting_bookings',
      (bookings ?? []).filter((r: any) => isTestRecord(r.guest_name, r.guest_email)),
      [{ status: 'cancelled', updated_at: now }, { status: 'cancelled' }])

    const { data: sequences } = await service.from('sequences').select('id, name, status').eq('status', 'active').limit(500)
    await run('sequencesPaused', 'sequences',
      (sequences ?? []).filter((r: any) => isTestRecord(r.name)),
      [{ status: 'paused', updated_at: now }, { status: 'paused' }])

    const { data: campaigns } = await service.from('campaigns').select('id, name, status').neq('status', 'archived').limit(500)
    await run('campaignsArchived', 'campaigns',
      (campaigns ?? []).filter((r: any) => isTestRecord(r.name)),
      [{ status: 'archived', updated_at: now }, { status: 'archived' }])

    await recordAdminAuditLog(service, {
      actorEmail: admin.user.email ?? 'info@alghahim.co.ke',
      action: 'test_records_archived',
      detail: 'TEST records archived/closed by market-readiness cleanup (nothing deleted)',
      metadata: { ...result, errors },
    })
    if (errors.length) {
      return NextResponse.json({ ok: false, error: `TEST archive incomplete: ${errors.join('; ')}`, result, preview: await counts(service) }, { status: 500 })
    }
    return NextResponse.json({ ok: true, result, preview: await counts(service) })
  }

  if (body.action === 'clean_dataset') {
    const batchSize = Math.min(2000, Math.max(1, Number(body.batchSize ?? 1000) || 1000))
    const { data: rows, error } = await service.from('imported_businesses')
      .select('id, business_name, email, phone, website, country, category, expertise, source_url')
      .is('cleaned_at', null).limit(batchSize)
    if (error) {
      return NextResponse.json({
        error: 'Dataset cleaning columns are not live yet. Apply migration 202612110009_market_readiness.sql, then run cleaning again. Nothing was changed.',
        migrationRequired: '202612110009_market_readiness.sql',
      }, { status: 503 })
    }
    let quarantined = 0
    for (const row of rows ?? []) {
      const cleaned = cleanDatasetRow(row)
      if (cleaned.quarantine_reason) quarantined++
      await service.from('imported_businesses')
        .update({ ...cleaned, cleaned_at: now, updated_at: now }).eq('id', row.id)
    }
    const { count: remaining } = await service.from('imported_businesses')
      .select('id', { count: 'exact', head: true }).is('cleaned_at', null)
    const result = { cleaned: rows?.length ?? 0, quarantined, remaining: remaining ?? 0 }
    await recordAdminAuditLog(service, {
      actorEmail: admin.user.email ?? 'info@alghahim.co.ke',
      action: 'dataset_cleaning_batch',
      detail: `Cleaned ${result.cleaned} dataset rows (${quarantined} quarantined, ${result.remaining} remaining)`,
      metadata: result,
    })
    return NextResponse.json({ ok: true, result })
  }

  return NextResponse.json({ error: 'Choose archive_test_records or clean_dataset.' }, { status: 400 })
}
