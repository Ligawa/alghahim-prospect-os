import 'server-only'

/**
 * Server-side client for the WhatsApp linked-device worker.
 *
 * The worker (worker/whatsapp-worker/) is a separate always-on service —
 * a linked-device session holds a persistent WebSocket, so it cannot run in
 * Vercel serverless functions. Prospect OS talks to it over HTTPS with a
 * shared secret. Session credentials live ONLY on the worker, encrypted at
 * rest there; they never reach the browser or the Prospect OS database.
 *
 * Env (Vercel, server-only):
 *   WHATSAPP_WORKER_URL     e.g. https://wa-worker.example.com
 *   WHATSAPP_WORKER_SECRET  shared secret, also set on the worker
 * When unset, the feature reports `not_configured` honestly instead of
 * showing a connect button that cannot work.
 */

export function whatsappWorkerConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_WORKER_URL && process.env.WHATSAPP_WORKER_SECRET)
}

export async function whatsappWorker<T = Record<string, unknown>>(
  path: string,
  body?: Record<string, unknown>,
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const base = process.env.WHATSAPP_WORKER_URL
  const secret = process.env.WHATSAPP_WORKER_SECRET
  if (!base || !secret) return { ok: false, status: 503, data: null }
  try {
    const response = await fetch(`${base.replace(/\/$/, '')}${path}`, {
      method: body ? 'POST' : 'GET',
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
      },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000),
    })
    const data = (await response.json().catch(() => null)) as T | null
    return { ok: response.ok, status: response.status, data }
  } catch {
    return { ok: false, status: 502, data: null }
  }
}

/** Constant-time-ish comparison for the worker -> app webhook secret. */
export function whatsappWebhookAuthorized(request: Request): boolean {
  const secret = process.env.WHATSAPP_WORKER_SECRET
  if (!secret) return false
  const header = request.headers.get('authorization') ?? ''
  const provided = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (provided.length !== secret.length) return false
  let diff = 0
  for (let i = 0; i < secret.length; i++) diff |= provided.charCodeAt(i) ^ secret.charCodeAt(i)
  return diff === 0
}
