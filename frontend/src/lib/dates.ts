const pad = (n: number) => String(n).padStart(2, '0');

/** Calendar day in the device's local timezone. */
export function toYmd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const today = () => toYmd(new Date());

export function fromYmd(ymd: string): Date {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(ymd: string, days: number): string {
  const d = fromYmd(ymd);
  d.setDate(d.getDate() + days);
  return toYmd(d);
}

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function dayLabel(ymd: string): string {
  const t = today();
  if (ymd === t) return 'Today';
  if (ymd === addDays(t, -1)) return 'Yesterday';
  if (ymd === addDays(t, 1)) return 'Tomorrow';
  const d = fromYmd(ymd);
  return `${WEEKDAYS[d.getDay()].slice(0, 3)}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function longDate(ymd: string): string {
  const d = fromYmd(ymd);
  return `${WEEKDAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function shortDate(ymd: string): string {
  const d = fromYmd(ymd);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

export function isValidYmd(ymd: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return false;
  return toYmd(fromYmd(ymd)) === ymd;
}

export function ageOn(dob: string, on = new Date()): number {
  const d = fromYmd(dob);
  let age = on.getFullYear() - d.getFullYear();
  if (on.getMonth() < d.getMonth() || (on.getMonth() === d.getMonth() && on.getDate() < d.getDate())) age--;
  return age;
}

/** Age in whole months, as the growth charts count it. */
export function ageMonthsOn(dob: string, on = new Date()): number {
  const d = fromYmd(dob);
  let months = (on.getFullYear() - d.getFullYear()) * 12 + on.getMonth() - d.getMonth();
  if (on.getDate() < d.getDate()) months--;
  return months;
}

export function deviceTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

export function greeting(): string {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
}

/** Best guess for the meal being logged right now. */
export function mealTypeForNow(): 'breakfast' | 'lunch' | 'dinner' | 'snack' {
  const h = new Date().getHours();
  if (h >= 5 && h < 11) return 'breakfast';
  if (h >= 11 && h < 15) return 'lunch';
  if (h >= 18 && h < 23) return 'dinner';
  return 'snack';
}

/** How long ago something happened, in a few characters: "now", "5 min", "3 h", "2 d", then the date. */
export function timeAgo(iso: string): string {
  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h`;
  if (minutes < 7 * 24 * 60) return `${Math.floor(minutes / (24 * 60))} d`;
  return shortDate(toYmd(new Date(iso)));
}

/** The time of day something happened, as the phone shows times: "18:12" or "6:12 pm". */
export function clockTime(iso: string): string {
  return new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}
