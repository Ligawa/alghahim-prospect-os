import { NextResponse } from 'next/server'
import { createServerClient, createServiceClient } from '@/lib/supabase/server'
import { recordAuditEvent } from '@/lib/audit'
import { ENTITLEMENTS, getWorkspaceEntitlements, upgradeRequired, type Tier } from '@/lib/entitlements'
import { DIRECTORY_CATEGORIES, DIRECTORY_COUNTRIES, leadRowFromListing, normalizeWebsite, type BusinessListing } from '@/lib/directory'
import { EMAIL_PATTERN, createSubscriptionInvite, generateTemporaryPassword, requestOrigin, sendSubscriptionEmail, sendWelcomeEmail, subscriptionLinkFor } from '@/lib/onboarding'
import { isPlanKey } from '@/lib/paystack'
import { isResendConfigured } from '@/lib/resend'

const PLANS = Object.keys(ENTITLEMENTS) as Tier[]
const MEMBER_ROLES = ['workspace_admin', 'manager', 'sdr']

const clean = (value: unknown, max = 200) => String(value ?? '').trim().slice(0, max)

async function requireSuperAdmin() {
  const supabase = await createServerClient()
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return null
  const { data: admin } = await supabase.from('app_admin_roles').select('role').eq('user_id', user.id).eq('role', 'super_admin').maybeSingle()
  return admin ? user : null
}

export async function POST(request: Request) {
  const admin = await requireSuperAdmin()
  if (!admin) return NextResponse.json({ error: 'Super Admin access required.' }, { status: 403 })
  const body = await request.json().catch(() => null)
  if (!body || typeof body !== 'object') return NextResponse.json({ error: 'Invalid request.' }, { status: 400 })

  const loginUrl = `${new URL(request.url).origin}/login`
  return body.type === 'user' ? onboardUser(admin.id, body, loginUrl) : onboardBusiness(admin.id, body, loginUrl, requestOrigin(request))
}

async function onboardBusiness(adminId: string, body: Record<string, unknown>, loginUrl: string, origin: string) {
  const companyName = clean(body.companyName)
  const workspaceName = clean(body.workspaceName) || companyName
  const ownerName = clean(body.ownerName)
  const ownerEmail = clean(body.ownerEmail).toLowerCase()
  const plan = clean(body.plan) as Tier
  const useLink = body.accountSetup === 'subscription_link'
  const sendWelcome = body.sendWelcome !== false
  if (!companyName || !ownerName) return NextResponse.json({ error: 'Company name and the owner name are required.' }, { status: 400 })
  if (!EMAIL_PATTERN.test(ownerEmail)) return NextResponse.json({ error: 'Enter a valid owner email.' }, { status: 400 })
  if (!PLANS.includes(plan)) return NextResponse.json({ error: 'Choose a valid plan.' }, { status: 400 })
  if (useLink && !isPlanKey(plan)) return NextResponse.json({ error: 'A subscription link needs a paid plan. Choose Starter, Growth or Professional.' }, { status: 400 })

  const providedPassword = useLink ? '' : String(body.password ?? '')
  if (providedPassword && providedPassword.length < 8) return NextResponse.json({ error: 'A custom password needs at least 8 characters.' }, { status: 400 })
  const password = providedPassword || generateTemporaryPassword()

  const listing = body.listInDirectory === true ? (body.listing as Record<string, unknown> | undefined) ?? {} : null
  const category = clean(listing?.category)
  const town = clean(listing?.town)
  const country = clean(listing?.country) || 'Kenya'
  if (listing) {
    if (!(DIRECTORY_CATEGORIES as readonly string[]).includes(category)) return NextResponse.json({ error: 'Choose a directory category for this business.' }, { status: 400 })
    if (town.length < 2) return NextResponse.json({ error: 'Enter the town or city for the directory listing.' }, { status: 400 })
    if (!(DIRECTORY_COUNTRIES as readonly string[]).includes(country)) return NextResponse.json({ error: 'Choose a directory country.' }, { status: 400 })
    if (body.listingConsent !== true) return NextResponse.json({ error: 'Confirm the business agreed to be listed in the directory.' }, { status: 400 })
  }

  const service = createServiceClient()
  const { data: owner, error: ownerError } = await service.auth.admin.createUser({ email: ownerEmail, password, email_confirm: true, app_metadata: { role: 'admin' }, user_metadata: { full_name: ownerName } })
  if (ownerError || !owner.user) return NextResponse.json({ error: ownerError?.message ?? 'Unable to create the workspace owner.' }, { status: 400 })
  const ownerId = owner.user.id

  const rollback = async () => { await service.auth.admin.deleteUser(ownerId) }

  const { data: workspace, error: workspaceError } = await service.from('workspaces').insert({ name: workspaceName, company_name: companyName, description: clean(body.description, 1000), created_by: ownerId }).select().single()
  if (workspaceError || !workspace) {
    console.error('[v0] onboard workspace failed', workspaceError)
    await rollback()
    return NextResponse.json({ error: 'Unable to create the workspace.' }, { status: 500 })
  }

  const { error: memberError } = await service.from('workspace_members').insert({ workspace_id: workspace.id, user_id: ownerId, role: 'workspace_admin' })
  if (memberError) {
    console.error('[v0] onboard member failed', memberError)
    await service.from('workspaces').delete().eq('id', workspace.id)
    await rollback()
    return NextResponse.json({ error: 'Unable to add the owner to the workspace.' }, { status: 500 })
  }

  await service.from('profiles').upsert({ id: ownerId, full_name: ownerName, company_name: companyName })

  const grantNow = !useLink && plan !== 'free'
  const { error: subscriptionError } = await service.from('workspace_subscriptions').upsert({ workspace_id: workspace.id, plan: useLink ? 'free' : plan, status: grantNow ? 'active' : 'inactive', updated_at: new Date().toISOString() })
  if (subscriptionError) console.error('[v0] onboard subscription failed', subscriptionError)

  const warnings: string[] = []
  if (subscriptionError) warnings.push('The plan could not be assigned. Set it again from Billing.')

  let listed = false
  if (listing) {
    const { data: created, error: listingError } = await service.from('business_listings').insert({
      business_name: companyName,
      category,
      description: clean(body.description, 1000),
      town,
      country,
      address: clean(listing.address) || null,
      phone: clean(listing.phone, 40) || null,
      email: ownerEmail,
      website: normalizeWebsite(clean(listing.website)) || null,
      contact_name: ownerName,
      consent_to_contact: true,
      status: 'approved',
      reviewed_by: adminId,
      reviewed_at: new Date().toISOString(),
    }).select('id, business_name, category, description, town, country, address, phone, email, website, contact_name, status, lead_id, created_at').single<BusinessListing>()
    if (listingError || !created) {
      console.error('[v0] onboard listing failed', listingError)
      warnings.push('The directory listing could not be created. Add it from the directory page.')
    } else {
      const { data: lead } = await service.from('leads').upsert(leadRowFromListing(created), { onConflict: 'place_id' }).select('id').single()
      if (lead) await service.from('business_listings').update({ lead_id: lead.id }).eq('id', created.id)
      listed = true
    }
  }

  let emailed = false
  let subscriptionLink: string | undefined
  if (useLink && isPlanKey(plan)) {
    const invite = await createSubscriptionInvite(service, { workspaceId: workspace.id, ownerUserId: ownerId, ownerEmail, ownerName, plan, createdBy: adminId })
    if (!invite.ok) {
      console.error('[v0] onboard invite failed', invite.error)
      await service.from('workspaces').delete().eq('id', workspace.id)
      await rollback()
      return NextResponse.json({ error: 'Unable to create the subscription link.' }, { status: 500 })
    }
    subscriptionLink = subscriptionLinkFor(origin, invite.token)
    if (!isResendConfigured()) warnings.push('The subscription email was not sent because Resend is not configured. Copy the link and send it to the owner.')
    else {
      const result = await sendSubscriptionEmail({ to: ownerEmail, name: ownerName, companyName, plan, link: subscriptionLink, expiresAt: invite.expiresAt }, `subscription-invite/${invite.inviteId}/${invite.tokenHash.slice(0, 16)}`)
      emailed = result.ok
      if (!result.ok) {
        console.error('[v0] onboard subscription email failed', result.error)
        warnings.push('The subscription email could not be sent. Copy the link and send it to the owner directly.')
      }
    }
  } else if (sendWelcome) {
    if (!isResendConfigured()) warnings.push('Welcome email was not sent because Resend is not configured.')
    else {
      const result = await sendWelcomeEmail({ to: ownerEmail, name: ownerName, workspaceName, role: 'workspace_admin', password, loginUrl, planLabel: ENTITLEMENTS[plan].label }, `onboard-business/${ownerId}`)
      emailed = result.ok
      if (!result.ok) {
        console.error('[v0] onboard welcome email failed', result.error)
        warnings.push('The welcome email could not be sent. Share the temporary password with the owner directly.')
      }
    }
  }

  await recordAuditEvent(service, { actorId: adminId, workspaceId: workspace.id, eventType: 'business_onboarded', metadata: { companyName, workspaceName, ownerUserId: ownerId, ownerEmail, plan, accountSetup: useLink ? 'subscription_link' : 'temporary_password', listedInDirectory: listed, welcomeEmailSent: emailed } })

  return NextResponse.json({ workspace, plan, listed, emailed, warnings, subscriptionLink, temporaryPassword: useLink || emailed ? undefined : password }, { status: 201 })
}

async function onboardUser(adminId: string, body: Record<string, unknown>, loginUrl: string) {
  const workspaceId = clean(body.workspaceId)
  const displayName = clean(body.displayName)
  const email = clean(body.email).toLowerCase()
  const role = clean(body.role) || 'sdr'
  const sendWelcome = body.sendWelcome !== false
  if (!workspaceId || !displayName) return NextResponse.json({ error: 'Choose a workspace and enter the user name.' }, { status: 400 })
  if (!EMAIL_PATTERN.test(email)) return NextResponse.json({ error: 'Enter a valid email.' }, { status: 400 })
  if (!MEMBER_ROLES.includes(role)) return NextResponse.json({ error: 'Choose a valid workspace role.' }, { status: 400 })

  const providedPassword = String(body.password ?? '')
  if (providedPassword && providedPassword.length < 8) return NextResponse.json({ error: 'A custom password needs at least 8 characters.' }, { status: 400 })
  const password = providedPassword || generateTemporaryPassword()

  const service = createServiceClient()
  const { data: workspace } = await service.from('workspaces').select('id, name').eq('id', workspaceId).maybeSingle()
  if (!workspace) return NextResponse.json({ error: 'Workspace not found.' }, { status: 404 })

  const plan = await getWorkspaceEntitlements(service, workspaceId)
  const { count: memberCount } = await service.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', workspaceId)
  if ((memberCount ?? 0) >= plan.seats) return upgradeRequired(`${plan.label} includes ${plan.seats} seat${plan.seats === 1 ? '' : 's'} and this workspace has used them all. Upgrade its plan first.`)

  const { data: created, error: createError } = await service.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { role }, user_metadata: { full_name: displayName } })
  if (createError || !created.user) return NextResponse.json({ error: createError?.message ?? 'Unable to create this user.' }, { status: 400 })

  const { error: memberError } = await service.from('workspace_members').upsert({ workspace_id: workspaceId, user_id: created.user.id, role }, { onConflict: 'workspace_id,user_id' })
  if (memberError) {
    console.error('[v0] onboard user member failed', memberError)
    await service.auth.admin.deleteUser(created.user.id)
    return NextResponse.json({ error: 'Unable to add this user to the workspace.' }, { status: 500 })
  }
  await service.from('profiles').upsert({ id: created.user.id, full_name: displayName })

  const warnings: string[] = []
  let emailed = false
  if (sendWelcome) {
    if (!isResendConfigured()) warnings.push('Welcome email was not sent because Resend is not configured.')
    else {
      const result = await sendWelcomeEmail({ to: email, name: displayName, workspaceName: workspace.name, role, password, loginUrl, planLabel: plan.label }, `onboard-user/${created.user.id}`)
      emailed = result.ok
      if (!result.ok) {
        console.error('[v0] onboard user welcome email failed', result.error)
        warnings.push('The welcome email could not be sent. Share the temporary password with the user directly.')
      }
    }
  }

  await recordAuditEvent(service, { actorId: adminId, workspaceId, eventType: 'member_invited', metadata: { invitedUserId: created.user.id, role, displayName, email, welcomeEmailSent: emailed } })

  return NextResponse.json({ member: { user_id: created.user.id, role, display_name: displayName }, emailed, warnings, temporaryPassword: emailed ? undefined : password }, { status: 201 })
}
