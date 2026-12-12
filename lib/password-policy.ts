/** Minimum password length (Security PR-E: raised 8 -> 12). */
export const MIN_PASSWORD_LENGTH = 12
export function passwordTooShort(password: string) {
  return password.length < MIN_PASSWORD_LENGTH
}
