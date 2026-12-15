import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

/** H6: SSRF guard shared by SMTP, iCal feeds and website enrichment. */
export function isPrivateIp(ip: string): boolean {
  const v = ip.toLowerCase().replace(/^::ffff:/, '')
  if (v.includes(':')) {
    return v === '::1' || v === '::' || v.startsWith('fe8') || v.startsWith('fe9') || v.startsWith('fea') || v.startsWith('feb')
      || v.startsWith('fc') || v.startsWith('fd') || v.startsWith('ff')
  }
  const p = v.split('.').map(Number)
  if (p.length !== 4 || p.some((n) => Number.isNaN(n))) return true
  const [a, b] = p
  return a === 0 || a === 10 || a === 127 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 0 || b === 88 || b === 168))
    || (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0) || a >= 224
}

export async function assertPublicHost(hostname: string): Promise<boolean> {
  const host = hostname.trim().toLowerCase().replace(/\.$/, '')
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || host.endsWith('.home.arpa')) return false
  if (isIP(host)) return !isPrivateIp(host)
  try {
    const records = await lookup(host, { all: true, verbatim: true })
    return records.length > 0 && records.every((r) => !isPrivateIp(r.address))
  } catch { return false }
}

/** Fetch text with manual redirect re-validation and a hard byte cap. */
export async function safeFetchText(rawUrl: string, opts: { maxBytes: number; timeoutMs?: number; headers?: Record<string, string>; httpsOnly?: boolean }): Promise<{ ok: boolean; status: number; contentType: string; text: string; finalUrl: string }> {
  let url: URL
  try { url = new URL(rawUrl) } catch { return { ok: false, status: 0, contentType: '', text: '', finalUrl: '' } }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 8000)
  try {
    for (let hop = 0; hop <= 3; hop++) {
      if (url.protocol !== 'https:' && (opts.httpsOnly || url.protocol !== 'http:')) return { ok: false, status: 0, contentType: '', text: '', finalUrl: url.toString() }
      if (url.username || url.password || !(await assertPublicHost(url.hostname))) return { ok: false, status: 0, contentType: '', text: '', finalUrl: url.toString() }
      const response = await fetch(url, { signal: controller.signal, redirect: 'manual', headers: opts.headers, cache: 'no-store' })
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        const location = response.headers.get('location')
        if (!location || hop === 3) return { ok: false, status: response.status, contentType: '', text: '', finalUrl: url.toString() }
        url = new URL(location, url)
        continue
      }
      const reader = response.body?.getReader()
      let text = ''
      if (reader) {
        const decoder = new TextDecoder()
        let bytes = 0
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          bytes += value.byteLength
          if (bytes > opts.maxBytes) { await reader.cancel().catch(() => {}); break }
          text += decoder.decode(value, { stream: true })
        }
        text += decoder.decode()
      }
      return { ok: response.ok, status: response.status, contentType: response.headers.get('content-type') ?? '', text: text.slice(0, opts.maxBytes), finalUrl: url.toString() }
    }
    return { ok: false, status: 0, contentType: '', text: '', finalUrl: url.toString() }
  } catch {
    return { ok: false, status: 0, contentType: '', text: '', finalUrl: url.toString() }
  } finally { clearTimeout(timer) }
}
