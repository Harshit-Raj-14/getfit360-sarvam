import { addDays, fromYmd, shortDate, today, toYmd } from '@/lib/dates';

// How times and days are written in a conversation and in the list of conversations.

const pad = (n: number) => String(n).padStart(2, '0');

/** The time of day on the phone's own clock: "9:05 am". */
export function clock(iso: string): string {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${pad(d.getMinutes())} ${h < 12 ? 'am' : 'pm'}`;
}

/** The chip between two days of a conversation: "Today", "Yesterday", "3 Oct", and the year for an older one. */
export function chatDayLabel(ymd: string): string {
  const t = today();
  if (ymd === t) return 'Today';
  if (ymd === addDays(t, -1)) return 'Yesterday';
  const sameYear = ymd.slice(0, 4) === t.slice(0, 4);
  return sameYear ? shortDate(ymd) : `${shortDate(ymd)} ${fromYmd(ymd).getFullYear()}`;
}

/** When a conversation was last written in, for its row in the list: the time today, then the day. */
export function listTime(iso: string): string {
  const ymd = toYmd(new Date(iso));
  return ymd === today() ? clock(iso) : chatDayLabel(ymd);
}
