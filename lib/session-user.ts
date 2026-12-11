/**
 * Session user resolution with a claims fallback (11 Dec 2026 live check:
 * "Sign in required" while signed in, and ?view=Overview landing on the
 * public homepage).
 *
 * Root cause: many parallel requests (proxy + dashboard + workspace +
 * admin overview + browser client) can all hit an access-token expiry
 * boundary together and race to refresh with the same rotating refresh
 * token. The loser gets an invalid-refresh-token error from getUser()
 * even though the access token it already holds is still valid.
 * getClaims() verifies that access token's JWT, so a valid token still
 * identifies the user instead of bouncing them to sign-in. A genuinely
 * expired/revoked token fails claims verification too and stays signed
 * out. The 10-minute inactivity policy is unchanged.
 */
export type SessionUser = {
  id: string
  email?: string
  app_metadata: Record<string, unknown>
  user_metadata: Record<string, unknown>
}

type AuthLike = {
  getUser: () => Promise<{ data: { user: unknown }; error?: unknown }>
  getClaims?: () => Promise<{ data: { claims: Record<string, unknown> } | null; error?: unknown }>
}

/** Build a minimal user from verified JWT claims; null when unusable. */
export function userFromClaims(claims: Record<string, unknown> | null | undefined): SessionUser | null {
  if (!claims || typeof claims.sub !== 'string' || !claims.sub) return null
  const exp = typeof claims.exp === 'number' ? claims.exp : null
  if (exp !== null && exp * 1000 <= Date.now()) return null
  return {
    id: claims.sub,
    email: typeof claims.email === 'string' ? claims.email : undefined,
    app_metadata: (claims.app_metadata as Record<string, unknown>) ?? {},
    user_metadata: (claims.user_metadata as Record<string, unknown>) ?? {},
  }
}

export async function resolveSessionUser(auth: AuthLike): Promise<SessionUser | null> {
  try {
    const { data } = await auth.getUser()
    if (data.user) return data.user as SessionUser
  } catch {
    // Fall through to claims: a lost refresh race must not sign out a
    // user whose access token is still valid.
  }
  if (!auth.getClaims) return null
  try {
    const { data } = await auth.getClaims()
    return userFromClaims(data?.claims)
  } catch {
    return null
  }
}
