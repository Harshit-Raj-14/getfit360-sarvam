export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** A message that is safe to show to the user. */
export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    // The server's own wording says how long to wait.
    if (err.code === 'OTP_COOLDOWN') return err.message;
    if (err.code === 'OTP_LIMIT') return 'Too many codes requested. Please try again in a while.';
    if (err.code === 'RATE_LIMITED') return 'Too many attempts. Please wait a few minutes and try again.';
    if (err.code === 'AI_QUOTA_EXCEEDED') return "You've used today's AI analyses. You can still search foods or add them by hand.";
    if (err.code === 'AI_PROVIDER_ERROR') return "We couldn't analyse that just now. Try again, or add the food by hand.";
    if (err.code === 'AI_NOT_CONFIGURED') return 'Working out nutrition is switched off on the server. Add the food yourself instead.';
    if (err.code === 'NETWORK') return 'We are nothing without your internet. Turn on Wi-Fi or mobile data and try again.';
    if (err.code === 'SERVER_UNREACHABLE') return "Your internet looks fine, but we can't reach our server. Please try again in a moment.";
    // A crash on the server is ours to explain, not the server's: its wording is for developers.
    // (502 and 503 carry their own reasons, e.g. a code that could not be sent.)
    if (err.status === 500 || err.code === 'INTERNAL_ERROR') return OUR_FAULT;
    return err.message;
  }
  return OUR_FAULT;
}

const OUR_FAULT = "It's not you, it's us. Please try again in a moment.";

/** The phone has no internet connection. */
export const isNetworkError = (err: unknown) => err instanceof ApiError && err.code === 'NETWORK';

/** The phone is online but the server gave no answer: it is down, or the connection to it dropped. */
export const isServerUnreachable = (err: unknown) => err instanceof ApiError && err.code === 'SERVER_UNREACHABLE';
