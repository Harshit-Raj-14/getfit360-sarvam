import { env } from '../lib/env';

// TODO(remove before launch): test accounts with a fixed code (see "TO DO.md").
//
// For the addresses in TEST_OTP_EMAILS, every code (sign-in, adding an email, a dietitian
// adding a client) is TEST_OTP_CODE, nothing is emailed, and the limits on asking for codes do
// not apply. The addresses may well be real inboxes that belong to someone else: they must
// never be sent anything. Both settings empty = no test accounts.

/** The fixed code for this email, or null when it is not a test account. */
export function testCodeFor(email: string | null | undefined): string | null {
  if (!env.TEST_OTP_CODE || !email) return null;
  return env.TEST_OTP_EMAILS.includes(email.trim().toLowerCase()) ? env.TEST_OTP_CODE : null;
}
