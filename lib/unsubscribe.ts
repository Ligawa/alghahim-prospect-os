import { createHmac, timingSafeEqual } from 'node:crypto'

const TOKEN_VERSION = 'v1'

function secret() {
  return process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_JWT_SECRET || 'development-unsubscribe-secret'
}

function signature(payload: string) {
  return createHmac('sha256', secret()).update(payload).digest('base64url')
}

export function createUnsubscribeToken(leadId: string) {
  const payload = `${TOKEN_VERSION}.${leadId}`
  return `${payload}.${signature(payload)}`
}

export function readUnsubscribeToken(token: string) {
  const parts = token.split('.')
  if (parts.length !== 3 || parts[0] !== TOKEN_VERSION || !parts[1] || !parts[2]) return null
  const payload = `${parts[0]}.${parts[1]}`
  const expected = Buffer.from(signature(payload))
  const received = Buffer.from(parts[2])
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null
  return { leadId: parts[1] }
}

export function unsubscribeUrl(origin: string, leadId: string) {
  return `${origin.replace(/\/$/, '')}/api/unsubscribe/${createUnsubscribeToken(leadId)}`
}

export function requestOrigin(request: Request) {
  const forwardedHost = request.headers.get('x-forwarded-host') ?? request.headers.get('host')
  if (!forwardedHost) return new URL(request.url).origin
  const protocol = request.headers.get('x-forwarded-proto')?.split(',')[0] ?? (forwardedHost.startsWith('localhost') ? 'http' : 'https')
  return `${protocol}://${forwardedHost}`
}

export function escapeHtml(value: string) {
  return value.replace(/[&<>'"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;' })[character] ?? character)
}

export function unsubscribePage(title: string, message: string) {
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><style>body{font-family:system-ui,sans-serif;background:#f8fafc;color:#172033;margin:0;display:grid;place-items:center;min-height:100vh}.card{background:white;border:1px solid #e2e8f0;border-radius:16px;padding:32px;max-width:480px;box-shadow:0 10px 30px #0f172a12}h1{font-size:24px;margin:0 0 12px}p{line-height:1.6;color:#526078}</style></head><body><main class="card"><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p></main></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' } })
}

export function unsubscribeError(message: string, status = 400) {
  return unsubscribePage('Unsubscribe link unavailable', message)
}
