/** Applies to new passwords; restored backups keep theirs. */
export const MIN_PASSWORD_LENGTH = 12;

/** What is wrong with a new password, or null when it can be used. */
export function newPasswordProblem(password: string, repeated: string): string | null {
  if (!password) return "Choose a password.";
  if (password.length < MIN_PASSWORD_LENGTH) return `Use at least ${MIN_PASSWORD_LENGTH} characters for the password.`;
  return password === repeated ? null : "The passwords do not match.";
}
