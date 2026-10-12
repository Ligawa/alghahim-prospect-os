import { randomInt } from 'node:crypto'
import { sendResendEmail } from '@/lib/resend'

const SENDER = 'Alghahim Africa <prospects@alghahim.co.ke>'
const PASSWORD_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789'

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
