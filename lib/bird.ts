const BIRD_API = 'https://api.bird.com'

export class BirdError extends Error {
  constructor(message: string, readonly status: number, readonly retryable: boolean) {
    super(message)
  }
}

export function birdConfigured() {
  return Boolean(process.env.BIRD_ACCESS_KEY && process.env.BIRD_WORKSPACE_ID && process.env.BIRD_CHANNEL_ID)
}

export async function sendBirdSms(to: string, text: string): Promise<{ id: string; status: string }> {
  const { BIRD_ACCESS_KEY, BIRD_WORKSPACE_ID, BIRD_CHANNEL_ID } = process.env
  if (!BIRD_ACCESS_KEY || !BIRD_WORKSPACE_ID || !BIRD_CHANNEL_ID) throw new BirdError('Bird SMS is not configured. Set BIRD_ACCESS_KEY, BIRD_WORKSPACE_ID and BIRD_CHANNEL_ID.', 500, false)
  const response = await fetch(`${BIRD_API}/workspaces/${BIRD_WORKSPACE_ID}/channels/${BIRD_CHANNEL_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `AccessKey ${BIRD_ACCESS_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ receiver: { contacts: [{ identifierKey: 'phonenumber', identifierValue: to }] }, body: { type: 'text', text: { text } } }),
    signal: AbortSignal.timeout(15000),
  })
  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    const detail = typeof payload?.message === 'string' ? payload.message : `Bird responded with ${response.status}.`
    throw new BirdError(detail, response.status, response.status === 429 || response.status >= 500)
  }
  return { id: String(payload.id ?? ''), status: String(payload.status ?? 'accepted') }
}
