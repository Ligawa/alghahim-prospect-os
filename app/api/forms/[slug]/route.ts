import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { isResendConfigured, sendResendEmail } from '@/lib/resend'
import {
  CONSENT_TEXT,
  FORM_COLUMNS,
  isHoneypotFilled,
  parseFormFields,
  recordSubmission,
  validateSubmission,
  type FormRow,
} from '@/lib/forms'
import { ipHashFromRequest, isRateLimited, oneHourAgoIso, overHourlyCap } from '@/lib/public-rate-limit'
import { claimPublicUsage, hashBucket } from '@/lib/provider-quotas'

export const dynamic = 'force-dynamic'

/**
 * Public form API (§3.3) for the one landing-page template at /f/<slug>.
 * No sign-in. A form that is switched off (the §9 Q11 default) is
 * indistinguishable from a missing one. Spam protection: honeypot plus
 * max 4 submissions per hour per IP and per visitor email.
 */

const SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'

function escapeHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[char]!)
}

async function loadForm(slug: string): Promise<{ form: FormRow; workspaceName: string } | null> {
  const service = createServiceClient()
  const { data, error } = await service
    .from('forms')
    .select(FORM_COLUMNS)
    .eq('slug', slug)
    .eq('enabled', true)
    .maybeSingle()
  if (error) {
    console.error('[forms] public lookup failed (migration 202612110002 applied?)', error)
    return null
  }
  if (!data) return null
  const form: FormRow = {
    ...(data as unknown as FormRow),
    fields: parseFormFields((data as Record<string, unknown>).fields),
  }
  const { data: workspace } = await service
    .from('workspaces')
    .select('name, company_name')
    .eq('id', form.workspace_id)
    .maybeSingle()
  const workspaceName = String(workspace?.company_name || workspace?.name || 'Prospect OS')
  return { form, workspaceName }
}

function notAvailable() {
  return NextResponse.json({ error: 'This form is not available.' }, { status: 404 })
}

export async function GET(_request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const loaded = await loadForm(slug)
  if (!loaded) return notAvailable()
  const { form, workspaceName } = loaded
  return NextResponse.json({
    workspaceName,
    name: form.name,
    headline: form.headline,
    description: form.description,
    fields: form.fields,
    thankYouText: form.thank_you_text,
    consentText: CONSENT_TEXT,
  })
}

export async function POST(request: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const loaded = await loadForm(slug)
  if (!loaded) return notAvailable()
  const { form } = loaded
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null
  if (!body) return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  // Honeypot: answer exactly like a success, record nothing.
  if (isHoneypotFilled(body)) {
    return NextResponse.json({ ok: true, thankYouText: form.thank_you_text })
  }
  if (isRateLimited(`form:${ipHashFromRequest(request)}`)) {
    return NextResponse.json({ error: 'Too many submissions from this connection. Please try again in an hour.' }, { status: 429 })
  }

  const submission = validateSubmission(form, body)
  if (!submission.ok) return NextResponse.json({ error: submission.error }, { status: 400 })

  const service = createServiceClient()
  const { count } = await service
    .from('form_submissions')
    .select('id', { count: 'exact', head: true })
    .eq('form_id', form.id)
    .eq('visitor_email', submission.email)
    .gte('created_at', oneHourAgoIso())
  if (overHourlyCap(count ?? 0)) {
    return NextResponse.json({ error: 'Too many submissions for this email address. Please try again in an hour.' }, { status: 429 })
  }

  const [byIp, byEmail] = await Promise.all([
    claimPublicUsage(service, hashBucket(`form-ip:${form.id}:${ipHashFromRequest(request)}`), 'form_submissions', 20),
    claimPublicUsage(service, hashBucket(`form-email:${form.id}:${submission.email}`), 'form_submissions', 10),
  ])
  if (!byIp || !byEmail) return NextResponse.json({ error: 'Too many submissions today. Please try again tomorrow.' }, { status: 429 })
  const sourceUrl = typeof body.sourceUrl === 'string' ? body.sourceUrl.slice(0, 500) : null
  const recorded = await recordSubmission(service, form, submission, sourceUrl)

  // Owner notification: the form's notification email, else the owner.
  let notifyTo = form.notification_email
  if (!notifyTo) {
    try {
      const { data } = await service.auth.admin.getUserById(form.owner_id)
      notifyTo = data?.user?.email ?? null
    } catch {
      notifyTo = null
    }
  }
  if (notifyTo && isResendConfigured()) {
    const rows = form.fields
      .filter((field) => submission.values[field.key])
      .map((field) => [field.label, submission.values[field.key]] as [string, string])
    const sent = await sendResendEmail(
      {
        from: SENDER,
        to: [notifyTo],
        replyTo: `${submission.name.replace(/[<>\"]/g, '')} <${submission.email}>`,
        subject: `New submission: ${form.name} from ${submission.name}`,
        text: rows.map(([label, value]) => `${label}: ${value}`).join('\n'),
        html: `<h2>New form submission — ${escapeHtml(form.name)}</h2><table cellpadding="6">${rows.map(([label, value]) => `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`).join('')}</table><p>${recorded.prospectCreated ? 'A new prospect was created from this submission.' : 'Linked to the existing prospect with this email address.'}</p>`,
      },
      `form/${recorded.submissionId}/owner`,
    )
    if (!sent.ok) console.error('[forms] owner notification failed', sent.error)
  }

  return NextResponse.json({ ok: true, thankYouText: form.thank_you_text }, { status: 201 })
}
