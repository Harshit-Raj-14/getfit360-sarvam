import { db } from '../../db/client';
import { authEvents } from '../../db/schema';
import { logger } from '../../lib/logger';

/** Where a request came from, kept with sessions and events. */
export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
  device?: { platform?: string; model?: string; appVersion?: string };
}

export const NO_META: RequestMeta = { ip: null, userAgent: null };

export type AuthEventType =
  | 'signup'
  | 'login'
  | 'otp_sent'
  | 'otp_failed'
  | 'identity_added'
  | 'account_deleted'
  | 'account_restored'
  | 'logout'
  | 'sessions_revoked'
  | 'refresh_rejected';

interface AuthEvent {
  type: AuthEventType;
  userId?: string | null;
  sessionId?: string | null;
  method?: string | null;
  target?: string | null;
  meta?: RequestMeta;
  detail?: Record<string, unknown>;
}

/** Writes one line of the sign-in history. Never fails the request it describes. */
export async function recordAuthEvent(event: AuthEvent) {
  try {
    await db.insert(authEvents).values({
      type: event.type,
      userId: event.userId ?? null,
      sessionId: event.sessionId ?? null,
      method: event.method ?? null,
      target: event.target ?? null,
      ip: event.meta?.ip ?? null,
      userAgent: event.meta?.userAgent ?? null,
      detail: event.detail,
    });
  } catch (err) {
    logger.warn({ err, type: event.type }, 'Auth event was not recorded');
  }
}
