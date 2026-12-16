import { NextResponse } from 'next/server'

/** Log detail server-side; return generic message to caller. */
export function apiError(
  scope: string,
  error: unknown,
  status = 500,
  publicMessage = 'Something went wrong. Please try again.',
) {
  console.error(`[${scope}]`, error instanceof Error ? error.message : error)
  return NextResponse.json({ error: publicMessage }, { status })
}
