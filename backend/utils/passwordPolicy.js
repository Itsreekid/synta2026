// =====================================================
// PASSWORD POLICY — one rule for every place a password is chosen
// (registration, free-session account, password reset, admin reset).
// Applies to new passwords only: existing passwords keep working at login.
// =====================================================

/** Minimum length (security audit 2026-12-04: raised from 6; accounts hold a wallet balance). */
export const PASSWORD_MIN_LENGTH = 8;
/** bcrypt ignores everything after 72 bytes, so longer passwords are refused. */
export const PASSWORD_MAX_BYTES = 72;

/** French message describing what is wrong with a new password, or null when it is acceptable. */
export function passwordProblem(password) {
  if (typeof password !== "string" || password.length < PASSWORD_MIN_LENGTH) {
    return `Choisis un mot de passe d’au moins ${PASSWORD_MIN_LENGTH} caractères.`;
  }
  if (Buffer.byteLength(password) > PASSWORD_MAX_BYTES) return "Le mot de passe est trop long.";
  return null;
}
