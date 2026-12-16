import { NextResponse } from 'next/server'
import { createServiceClient } from '@/lib/supabase/server'
import { isPlanKey } from '@/lib/billing-plans'
import { recordAuditEvent } from '@/lib/audit'
import { claimPromoCode, validatePromoCode, type PromoCodeRow } from '@/lib/promo-codes'
import { SIGNUP_LIMITS, hashForRateLimit, isBlockedSignupEmail, looksAutomated, normalizePhone, verifyTurnstile } from '@/lib/signup-guard'
import { ipHashFromRequest, isRateLimited } from '@/lib/public-rate-limit'
import { isResendConfigured, sendResendEmail } from '@/lib/resend'
import { apiError } from '@/lib/api-error'

/**
 * Self-serve signup (Wilson, 11 Dec 2026): pricing CTA -> create account ->
 * land in the guided Getting started flow (plan/pilot is step 2). No contact-form dead end, no legacy Paystack checkout.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}))
  const email = String(body.email ?? '').trim().toLowerCase()
  const password = String(body.password ?? '')
  const name = String(body.name ?? '').trim()
  const company = String(body.company ?? '').trim()
  const phone = String(body.phone ?? '').trim()
  const planKey = body.plan
  if (!name || !company || !email || password.length < 12 || !phone || !isPlanKey(planKey)) {
    return NextResponse.json({ error: 'Complete all signup fields, choose a plan, and use a password of at least 12 characters.' }, { status: 400 })
  }
  // Security PR-A: abuse guard before any account is created.
  if (looksAutomated(body)) return NextResponse.json({ error: 'Could not create your account. Please try again.' }, { status: 400 })
  if (isBlockedSignupEmail(email)) {
    return NextResponse.json({ error: 'Use a permanent work email to create your account.' }, { status: 400 })
  }
  const ip = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? ''
  if (!(await verifyTurnstile(body.turnstileToken, ip))) {
    return NextResponse.json({ error: 'Verification check failed. Please try again.' }, { status: 400 })
  }
  const ipHash = ipHashFromRequest(request)
  const emailHash = hashForRateLimit(email)
  const phoneHash = hashForRateLimit(normalizePhone(phone))
  if (isRateLimited(`signup:${ipHash}`, Date.now(), SIGNUP_LIMITS.perIpPerHour)) {
    return NextResponse.json({ error: 'Too many signup attempts. Please try again later.' }, { status: 429 })
  }

  const service = createServiceClient()
  // Durable limits (signup_attempts, migration 202612120002). If the
  // migration is not applied yet, the in-memory IP limit above still
  // applies; apply the migration before/with merge for full cover.
  const hourAgo = new Date(Date.now() - 3600_000).toISOString()
  const dayAgo = new Date(Date.now() - 86400_000).toISOString()
  const [ipCount, emailCount, phoneCount] = await Promise.all([
    service.from('signup_attempts').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', hourAgo),
    service.from('signup_attempts').select('id', { count: 'exact', head: true }).eq('email_hash', emailHash).gte('created_at', hourAgo),
    service.from('signup_attempts').select('id', { count: 'exact', head: true }).eq('phone_hash', phoneHash).gte('created_at', dayAgo),
  ])
  if ((ipCount.count ?? 0) >= SIGNUP_LIMITS.perIpPerHour || (emailCount.count ?? 0) >= SIGNUP_LIMITS.perEmailPerHour || (phoneCount.count ?? 0) >= SIGNUP_LIMITS.perPhonePerDay) {
    return NextResponse.json({ error: 'Too many signup attempts. Please try again later.' }, { status: 429 })
  }
  await service.from('signup_attempts').insert({ ip_hash: ipHash, email_hash: emailHash, phone_hash: phoneHash })
  let promo: PromoCodeRow | null = null
  if (body.promoCode) {
    const validated = await validatePromoCode(service, body.promoCode)
    if ('error' in validated) return NextResponse.json({ error: validated.error }, { status: 400 })
    promo = validated.row
  }
  const { data: created, error: userError } = await service.auth.admin.createUser({
    email,
    password,
    email_confirm: false,
    user_metadata: { full_name: name, company_name: company, phone, chosen_plan: planKey },
    app_metadata: { approval_status: 'approved', payment_status: 'pending', chosen_plan: planKey },
  })
  if (userError || !created.user) {
    const duplicate = /already|exists|registered/i.test(userError?.message ?? '')
    return NextResponse.json({ error: duplicate ? 'We could not create an account with those details. If you already have an account, sign in or reset your password.' : 'Could not create account. Please check your details and retry.' }, { status: 400 })
  }

  // Email verification (PR-A): send Supabase confirmation link via
  // Resend. Pilot activation is gated on email_confirmed_at, so a
  // fake/unowned email cannot burn a free pilot. Fail closed: if the
  // verification email cannot be sent, roll the account back.
  const origin = new URL(request.url).origin
  const { data: linkData, error: linkError } = await service.auth.admin.generateLink({
    type: 'signup', email, password,
    options: { redirectTo: `${origin}/login?next=%2F%3Fview%3DOnboarding` },
  })
  const actionLink = linkData?.properties?.action_link
  const sent = !linkError && actionLink && isResendConfigured()
    ? await sendResendEmail({
        from: 'Prospect OS <info@alghahim.co.ke>', to: [email],
        subject: 'Verify your Prospect OS account',
        html: `<p>Welcome to Prospect OS, ${name.replace(/[<>&"']/g, '')}.</p><p><a href="${actionLink}">Verify your email</a> to activate your account, then sign in to continue guided setup and start your free pilot.</p>`,
        text: `Welcome to Prospect OS, ${name}. Verify your email: ${actionLink} then sign in to continue guided setup and start your free pilot.`,
      }, `signup-verify-${created.user.id}`)
    : { ok: false as const }
  if (!sent.ok) {
    await service.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: 'We could not send your verification email. Please try again shortly.' }, { status: 503 })
  }

  const { data: workspace, error: workspaceError } = await service
    .from('workspaces')
    .insert({ created_by: created.user.id, name: company, company_name: company })
    .select('id')
    .single()
  if (workspaceError || !workspace) {
    await service.auth.admin.deleteUser(created.user.id)
    return apiError('signup:workspace', workspaceError, 500, 'Could not create workspace.')
  }
  const { error: memberError } = await service.from('workspace_members').insert({ workspace_id: workspace.id, user_id: created.user.id, role: 'workspace_admin' })
  if (memberError) {
    // Roll back so a retry with the same email is not blocked as a
    // duplicate by a half-created account.
    await service.from('workspaces').delete().eq('id', workspace.id)
    await service.auth.admin.deleteUser(created.user.id)
    return apiError('signup:member', memberError, 500, 'Could not create workspace.')
  }

  // Record the chosen plan + billing phone so Settings > Billing and the
  // scheduled due-date prompt know where to send the STK. Access stays
  // free-tier until payment or pilot activation.
  await service.from('workspace_subscriptions').upsert({
    workspace_id: workspace.id,
    plan: planKey,
    status: 'inactive',
    provider: 'payhero',
    billing_phone: phone,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'workspace_id' })

  if (promo) {
    // Atomic claim (PR-D): one redemption per workspace, max_uses
    // enforced under lock. A failed claim rolls the signup back so a
    // promo cannot be burned or overshot by parallel signups.
    const claimed = await claimPromoCode(service, promo.code, workspace.id, created.user.id, null)
    if ('error' in claimed) {
      await service.from('workspace_members').delete().eq('workspace_id', workspace.id)
      await service.from('workspaces').delete().eq('id', workspace.id)
      await service.auth.admin.deleteUser(created.user.id)
      return NextResponse.json({ error: claimed.error }, { status: 400 })
    }
  }
  await recordAuditEvent(service, { actorId: created.user.id, workspaceId: workspace.id, eventType: 'signup_created', metadata: { plan: planKey, company, promoCode: promo?.code ?? null } })
  return NextResponse.json({ ok: true, workspaceId: workspace.id, plan: planKey, verificationRequired: true, redirect: '/login?next=%2F%3Fview%3DOnboarding' })
}
