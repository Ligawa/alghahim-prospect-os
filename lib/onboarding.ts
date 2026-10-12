import { createHash, randomBytes, randomInt } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import { sendResendEmail } from '@/lib/resend'
import { BILLING_CURRENCY, PLANS, type PlanKey } from '@/lib/paystack'

const SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'
export const INVITE_TTL_DAYS = 7

export const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export function generateTemporaryPassword(length = 14) {
  return Array.from({ length }, () => PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)]).join('')
}

function escapeHtml(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

const ROLE_LABELS: Record<string, string> = {
  workspace_admin: 'Workspace Admin',
  manager: 'Manager',
  sdr: 'Sales rep',
}

export async function sendWelcomeEmail(input: { to: string; name: string; workspaceName: string; role: string; password: string; loginUrl: string; planLabel?: string }, idempotencyKey: string) {
  const roleLabel = ROLE_LABELS[input.role] ?? input.role
  const rows = [
    ['Workspace', input.workspaceName],
    ['Your role', roleLabel],
    ...(input.planLabel ? [['Plan', input.planLabel]] : []),
    ['Email', input.to],
    ['Temporary password', input.password],
  ]
  const html = `<p>Hello ${escapeHtml(input.name)},</p><p>Your Alghahim Africa Prospect OS account is ready. Sign in with the details below and change your password after your first login.</p><table cellpadding="6">${rows.map(([label, value]) => `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`).join('')}</table><p><a href="${escapeHtml(input.loginUrl)}">Sign in to Prospect OS</a></p>`
  const text = `Hello ${input.name},\n\nYour Alghahim Africa Prospect OS account is ready.\n\n${rows.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\nSign in: ${input.loginUrl}\nPlease change your password after your first login.`
  return sendResendEmail({ from: SENDER, to: [input.to], subject: 'Your Prospect OS account is ready', html, text, replyTo: 'info@alghahim.co.ke' }, idempotencyKey)
}

export function requestOrigin(request: Request) {
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  const proto = request.headers.get('x-forwarded-proto') ?? 'https'
  return host ? `${proto}://${host}` : new URL(request.url).origin
}

export function hashInviteToken(token: string) {
  return createHash('sha256').update(token).digest('hex')
}

export function newInviteToken() {
  const token = randomBytes(32).toString('base64url')
  return { token, tokenHash: hashInviteToken(token) }
}

export function inviteExpiry() {
  return new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString()
}

export function subscriptionLinkFor(origin: string, token: string) {
  return `${origin}/subscribe/${token}`
}

export function formatPlanPrice(plan: PlanKey) {
  return `${BILLING_CURRENCY} ${PLANS[plan].monthlyPrice.toLocaleString('en-US')} per month`
}

export async function createSubscriptionInvite(service: SupabaseClient, input: { workspaceId: string; ownerUserId: string; ownerEmail: string; ownerName: string; plan: PlanKey; createdBy: string }) {
  await service.from('onboarding_invites').update({ status: 'revoked', updated_at: new Date().toISOString() }).eq('workspace_id', input.workspaceId).in('status', ['pending', 'password_set'])
  const { token, tokenHash } = newInviteToken()
  const expiresAt = inviteExpiry()
  const { data, error } = await service.from('onboarding_invites').insert({
    token_hash: tokenHash,
    workspace_id: input.workspaceId,
    owner_user_id: input.ownerUserId,
    owner_email: input.ownerEmail,
    owner_name: input.ownerName,
    plan: input.plan,
    expires_at: expiresAt,
    created_by: input.createdBy,
  }).select('id').single()
  if (error || !data) return { ok: false as const, error: error?.message ?? 'Unable to create the subscription link.' }
  return { ok: true as const, inviteId: data.id as string, token, tokenHash, expiresAt }
}

export async function sendSubscriptionEmail(input: { to: string; name: string; companyName: string; plan: PlanKey; link: string; expiresAt: string; passwordAlreadySet?: boolean }, idempotencyKey: string) {
  const plan = PLANS[input.plan]
  const price = formatPlanPrice(input.plan)
  const expires = new Date(input.expiresAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })
  const steps = input.passwordAlreadySet ? 'Open the link below to complete your subscription payment.' : 'Open the link below to choose your password and complete your subscription payment. Your workspace activates as soon as the payment is confirmed.'
  const rows = [
    ['Business', input.companyName],
    ['Plan', plan.name],
    ['Price', price],
    ['Sign-in email', input.to],
  ]
  const html = `<p>Hello ${escapeHtml(input.name)},</p><p>${escapeHtml(input.companyName)} has been set up on Alghahim Africa Prospect OS. ${escapeHtml(steps)}</p><table cellpadding="6">${rows.map(([label, value]) => `<tr><td><strong>${escapeHtml(label)}</strong></td><td>${escapeHtml(value)}</td></tr>`).join('')}</table><p><a href="${escapeHtml(input.link)}" style="display:inline-block;padding:12px 20px;background:#0f766e;color:#ffffff;border-radius:8px;text-decoration:none;font-weight:600">Set up password and subscribe</a></p><p>Or copy this link into your browser:<br>${escapeHtml(input.link)}</p><p>This link is personal to you and expires on ${escapeHtml(expires)}. Payments are processed securely by Paystack.</p>`
  const text = `Hello ${input.name},\n\n${input.companyName} has been set up on Alghahim Africa Prospect OS. ${steps}\n\n${rows.map(([label, value]) => `${label}: ${value}`).join('\n')}\n\nOpen this link: ${input.link}\n\nThis link is personal to you and expires on ${expires}. Payments are processed securely by Paystack.`
  return sendResendEmail({ from: SENDER, to: [input.to], subject: `Complete your ${plan.name} subscription on Prospect OS`, html, text, replyTo: 'info@alghahim.co.ke' }, idempotencyKey)
}

export type InviteRow = {
  id: string
  workspace_id: string
  owner_user_id: string
  owner_email: string
  owner_name: string
  plan: string
  status: 'pending' | 'password_set' | 'paid' | 'revoked'
  expires_at: string
}

export type InviteState = 'ready' | 'password_set' | 'paid' | 'expired' | 'revoked'

export function resolveInviteState(invite: Pick<InviteRow, 'status' | 'expires_at'>, subscriptionStatus: string | null): InviteState {
  if (invite.status === 'revoked') return 'revoked'
  if (invite.status === 'paid' || subscriptionStatus === 'active') return 'paid'
  if (new Date(invite.expires_at) < new Date()) return 'expired'
  return invite.status === 'password_set' ? 'password_set' : 'ready'
}
