/** The one super-admin account (Wilson, 11 Dec 2026). */
export const ADMIN_EMAIL = 'info@alghahim.co.ke'

export function isAdminEmail(email: string | null | undefined): boolean {
  return (email ?? '').trim().toLowerCase() === ADMIN_EMAIL
}
