import type { ClientSummary } from '@/api/dietitianTypes';
import type { ColorName } from '@/theme';
import { fromYmd } from '@/lib/dates';

// How a client is doing, worked out the same way on the client list, at the top of a client's
// page and in their Overview, so the three never disagree.

/** A client who has not logged a meal for this many days needs a word. */
export const QUIET_DAYS = 2;
const DAY_MS = 86_400_000;

/** Days since the client last logged a meal, counted in their own time zone. Null: never. */
export function quietDays(client: ClientSummary): number | null {
  if (!client.lastLoggedOn) return null;
  return Math.max(0, Math.round((fromYmd(client.today.date).getTime() - fromYmd(client.lastLoggedOn).getTime()) / DAY_MS));
}

/** Has gone quiet: no meal logged for QUIET_DAYS days or more, or never. Only for a client who is set up. */
export function isQuiet(client: ClientSummary): boolean {
  if (!client.onboarded) return false;
  const days = quietDays(client);
  return days === null || days >= QUIET_DAYS;
}

/** Wants the dietitian now: a message waiting, or gone quiet. */
export const needsAttention = (client: ClientSummary) => client.unreadMessages > 0 || isQuiet(client);

/** "Today", "Yesterday", "3 days ago", "2 weeks ago", "Never". */
export function lastLoggedWords(client: ClientSummary): string {
  const days = quietDays(client);
  if (days === null) return 'Never';
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`;
  return `${Math.floor(days / 30)} months ago`;
}

/** The one line that says how a client is doing, most pressing first, with the colour to show it in. */
export function statusOf(client: ClientSummary): { text: string; color: ColorName; icon: 'chatbubble' | 'alert-circle' | 'person-add' | 'checkmark-circle' | 'time-outline' } {
  if (!client.onboarded) return { text: 'Profile not set up yet', color: 'gradeC', icon: 'person-add' };
  if (client.unreadMessages > 0) {
    const n = client.unreadMessages;
    return { text: `${n} unread ${n === 1 ? 'message' : 'messages'}`, color: 'brand', icon: 'chatbubble' };
  }
  const days = quietDays(client);
  if (days === null) return { text: 'Has never logged a meal', color: 'danger', icon: 'alert-circle' };
  if (days >= QUIET_DAYS) return { text: `No meal logged for ${days} days`, color: 'danger', icon: 'alert-circle' };
  const meals = client.today.mealsLogged;
  if (meals > 0) return { text: `Logged today · ${meals} ${meals === 1 ? 'meal' : 'meals'}`, color: 'brand', icon: 'checkmark-circle' };
  return { text: 'Last logged yesterday', color: 'textMuted', icon: 'time-outline' };
}

/** Most pressing first: messages waiting, then the longest quiet. */
export function byUrgency(a: ClientSummary, b: ClientSummary): number {
  if (a.unreadMessages !== b.unreadMessages) return b.unreadMessages - a.unreadMessages;
  const quiet = (c: ClientSummary) => quietDays(c) ?? Number.MAX_SAFE_INTEGER;
  return quiet(b) - quiet(a);
}
