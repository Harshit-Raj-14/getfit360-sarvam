import type { OtpTarget } from '@/api/types';

export type Channel = OtpTarget['channel'];

/** Dialling code assumed when a phone number is typed without one. India first. */
export const DEFAULT_DIAL_CODE = '+91';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+[1-9]\d{7,14}$/;
/** A national number as people type it: 10 digits, with or without a leading 0. */
const LOCAL_PHONE_RE = /^0?(\d{10})$/;

/** What the user seems to be typing, to pick the hint shown under the box. */
export function looksLikeEmail(text: string): boolean {
  return /[@a-z]/i.test(text);
}

/**
 * Reads one "email or phone number" box. Returns where to send the code, or null while
 * what was typed is not yet a complete email address or phone number (or its channel is
 * switched off on the server).
 */
export function parseIdentifier(text: string, channels: readonly Channel[]): OtpTarget | null {
  const value = text.trim();
  if (!value) return null;

  if (looksLikeEmail(value)) {
    const email = value.toLowerCase();
    return channels.includes('email') && EMAIL_RE.test(email) ? { channel: 'email', email } : null;
  }

  if (!channels.includes('phone')) return null;
  const digits = value.replace(/[\s().-]/g, '').replace(/^00/, '+');
  if (PHONE_RE.test(digits)) return { channel: 'phone', phone: digits };
  const local = LOCAL_PHONE_RE.exec(digits);
  return local ? { channel: 'phone', phone: `${DEFAULT_DIAL_CODE}${local[1]}` } : null;
}
