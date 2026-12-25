// Usernames: what one may look like, and what to offer when the one asked for is taken.
// The same rule is in the app (frontend/src/lib/username.ts), so most mistakes never reach here.

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
/** Letters, digits and these four characters only. */
const ALLOWED = /^[A-Za-z0-9_#@-]+$/;

/** Usernames are compared without regard to case: "Harsh_17" and "harsh_17" are the same name. */
export const usernameKey = (username: string) => username.trim().toLowerCase();

/** Why a username cannot be used, in words the user can act on; null when it is fine. */
export function usernameProblem(username: string): string | null {
  const name = username.trim();
  if (name.length < USERNAME_MIN) return `Use at least ${USERNAME_MIN} characters`;
  if (name.length > USERNAME_MAX) return `Use at most ${USERNAME_MAX} characters`;
  if (!ALLOWED.test(name)) return 'Use only letters, numbers and _ # @ -';
  if (!/[A-Za-z0-9]/.test(name)) return 'Include at least one letter or number';
  return null;
}

/** What is left of any text once everything a username cannot hold is taken out. */
const usable = (text: string) => text.replace(/\s+/g, '_').replace(/[^A-Za-z0-9_#@-]/g, '');

/**
 * Names close to the one typed, to offer when it is taken: the same name with a short
 * number or a mark added, and ones made from the person's own name. They are only
 * candidates; the caller keeps the ones that are free.
 */
export function usernameCandidates(typed: string, fullName?: string | null, pick: () => number = Math.random): string[] {
  const base = usable(typed).slice(0, USERNAME_MAX - 4) || 'user';
  const number = (digits: number) => String(Math.floor(pick() * 9 * 10 ** (digits - 1)) + 10 ** (digits - 1));
  const words = (fullName ?? '').trim().toLowerCase().split(/\s+/).map(usable).filter(Boolean);
  const fromName = words.length ? [words.join('_'), words.join(''), `${words[0]}_${number(2)}`] : [];

  const candidates = [
    `${base}${number(2)}`,
    `${base}_${number(2)}`,
    `${base}${number(3)}`,
    `the_${base}`,
    `${base}_fit`,
    `${base}-${number(2)}`,
    ...fromName,
    `${base}${number(4)}`,
  ].map(c => c.slice(0, USERNAME_MAX));

  const seen = new Set([usernameKey(typed)]);
  return candidates.filter(c => usernameProblem(c) === null && !seen.has(usernameKey(c)) && !!seen.add(usernameKey(c)));
}
