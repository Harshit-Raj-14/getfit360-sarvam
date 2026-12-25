import { randomInt } from 'node:crypto';

// Dietitian referral codes: what they look like, and reading one back the way a person typed it.
//
// A code is the dietitian's first name and four random characters, e.g. PRIYA-7K3Q: easy to
// say out loud and to recognise, and too many to guess (32^4 per name, behind a rate limit).
// The random part leaves out 0/O and 1/I so it can be read off a screen without doubt.

export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const CODE_SUFFIX_LENGTH = 4;
const PREFIX_MAX = 6;
const PREFIX_FALLBACK = 'DIET';

/** Where a client entered a code: kept with each referral. */
export const REFERRAL_SOURCES = ['profile', 'after_onboarding', 'link', 'qr'] as const;
export type ReferralSource = (typeof REFERRAL_SOURCES)[number];

/** The name part: the first word of the name, in plain capital letters, at most six of them. */
export function codePrefix(name: string | null | undefined): string {
  const word = (name ?? '').trim().split(/\s+/)[0] ?? '';
  const letters = word
    .normalize('NFD')
    .replace(/[^A-Za-z]/g, '')
    .toUpperCase()
    .slice(0, PREFIX_MAX);
  return letters.length >= 2 ? letters : PREFIX_FALLBACK;
}

export function newCode(name: string | null | undefined, pick: (max: number) => number = randomInt): string {
  let suffix = '';
  for (let i = 0; i < CODE_SUFFIX_LENGTH; i++) suffix += CODE_ALPHABET[pick(CODE_ALPHABET.length)];
  return `${codePrefix(name)}-${suffix}`;
}

/**
 * A code as typed, in the stored form: capitals, no spaces, the hyphen put back if it was
 * left out ("priya 7k3q", "PRIYA7K3Q" → "PRIYA-7K3Q"). Null when it cannot be a code.
 */
export function normalizeCode(input: string): string | null {
  const plain = input.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (plain.length < 2 + CODE_SUFFIX_LENGTH || plain.length > PREFIX_MAX + CODE_SUFFIX_LENGTH) return null;
  const prefix = plain.slice(0, -CODE_SUFFIX_LENGTH);
  if (!/^[A-Z]+$/.test(prefix)) return null;
  return `${prefix}-${plain.slice(-CODE_SUFFIX_LENGTH)}`;
}

/** The address a code is shared as, or null while the server has no public address. */
export function joinUrl(base: string | undefined, code: string): string | null {
  return base ? `${base}/join/${encodeURIComponent(code)}` : null;
}
