// Usernames: what one may look like. The server has the same rule (server/src/lib/username.ts)
// and the last word; this copy lets the app say what is wrong as the user types.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;

/** What was typed with everything a username cannot hold taken out: letters, digits and _ # @ - stay. */
export const cleanUsername = (text: string) => text.replace(/[^A-Za-z0-9_#@-]/g, '').slice(0, USERNAME_MAX);

/** Why a username cannot be used, or null when it is fine. */
export function usernameProblem(username: string): string | null {
  const name = username.trim();
  if (name.length < USERNAME_MIN) return `Use at least ${USERNAME_MIN} characters`;
  if (name.length > USERNAME_MAX) return `Use at most ${USERNAME_MAX} characters`;
  if (!/^[A-Za-z0-9_#@-]+$/.test(name)) return 'Use only letters, numbers and _ # @ -';
  if (!/[A-Za-z0-9]/.test(name)) return 'Include at least one letter or number';
  return null;
}
