import { inArray } from 'drizzle-orm';
import { db } from '../db/client';
import { pushTokens } from '../db/schema';
import { env } from './env';
import { logger } from './logger';

// Push notifications through Expo's push service (works for both iOS and Android
// tokens issued by the Expo app). Swap this file to change the push vendor.

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const BATCH_SIZE = 100;

export interface PushMessage {
  title: string;
  body: string;
  data?: Record<string, unknown>;
  /** Android: the app's notification channel to show it on. */
  channelId?: string;
  /** The set of buttons the app registered under this name. */
  categoryId?: string;
}

/** Sends to every token; returns how many were accepted. Dead tokens are removed. */
export async function sendPush(tokens: string[], message: PushMessage): Promise<number> {
  let accepted = 0;
  const dead: string[] = [];

  for (let i = 0; i < tokens.length; i += BATCH_SIZE) {
    const batch = tokens.slice(i, i + BATCH_SIZE);
    try {
      const response = await fetch(EXPO_PUSH_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          ...(env.EXPO_ACCESS_TOKEN ? { Authorization: `Bearer ${env.EXPO_ACCESS_TOKEN}` } : {}),
        },
        body: JSON.stringify(batch.map(to => ({ to, sound: 'default', ...message }))),
      });
      const body = (await response.json()) as { data?: Array<{ status: string; details?: { error?: string } }> };
      (body.data ?? []).forEach((ticket, index) => {
        if (ticket.status === 'ok') accepted += 1;
        else if (ticket.details?.error === 'DeviceNotRegistered') dead.push(batch[index]);
      });
    } catch (err) {
      logger.warn({ err }, 'Push send failed');
    }
  }

  if (dead.length > 0) await db.delete(pushTokens).where(inArray(pushTokens.token, dead));
  return accepted;
}
