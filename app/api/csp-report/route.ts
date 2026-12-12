import { NextResponse } from 'next/server'

/** CSP violation sink (report-only phase). Body capped, never reflected. */
export async function POST(request: Request) {
  try {
    const text = (await request.text()).slice(0, 4096)
    console.warn('[csp-report]', text.replace(/\s+/g, ' ').slice(0, 1000))
  } catch { /* ignore */ }
  return new NextResponse(null, { status: 204 })
}
