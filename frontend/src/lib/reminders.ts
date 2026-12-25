import AsyncStorage from '@react-native-async-storage/async-storage';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import * as Device from 'expo-device';
import type * as NotificationsModule from 'expo-notifications';
import { Platform } from 'react-native';
import { api } from '@/api/client';
import type { MealTimes, MealType, Medicine, ReminderStyle, Settings } from '@/api/types';
import { draftStore } from './draft';

// Reminders are local notifications scheduled on this device from the user's settings; the
// server stores the settings but sends nothing. There are three kinds: drinking water, meal
// times and medicines. All of them go through the one timer below.
//
// Meals and medicines ring at the same time every day. Water is different: what is due
// depends on what has been drunk, so each water reminder is set for one moment only, a week
// ahead, and the list is rebuilt whenever water is logged or the app is opened. After a
// drink the next reminder comes a full interval later, and once the day's goal is met the
// rest of that day's are dropped.

const WATER = 'water';
const MEAL = 'meal';
const MEDICINE = 'medicine';
const CHANNEL = 'water';
// Water alarms and calls used to buzz with the phone's short notification sound; a call now rings like an alarm.
const OLD_LOUD_CHANNEL = 'water-alarm';
// An alarm proper: its own long ringing tone, played as an alarm so it is heard over a quiet
// ringer. A channel's sound cannot be changed once made, hence a new channel for the longer tone.
const ALARM_CHANNEL = 'alarms-2min';
const OLD_ALARM_CHANNEL = 'alarms';
/**
 * The ringing tones, bundled into the app by the notifications plugin (see app.json).
 * Android rings the long one, two minutes, until the alarm is answered. An iPhone never
 * plays a notification sound for more than 30 seconds, so it gets the short one.
 */
const ALARM_SOUND = Platform.OS === 'android' ? 'alarm_long.wav' : 'alarm.wav';
const MEAL_CHANNEL = 'meals';
const MEDICINE_CHANNEL = 'medicines';
// For a reminder with its sound switched off: it still shows, and the loud kinds still vibrate.
const SILENT_CHANNEL = 'reminders-silent';
const SILENT_ALARM_CHANNEL = 'alarms-silent';
const SILENT_CHANNELS = new Set([SILENT_CHANNEL, SILENT_ALARM_CHANNEL]);
/** How long an alarm or a call-style reminder goes on for before it gives up by itself. */
export const LOUD_REMINDER_MS = 2 * 60_000;
/** How long Snooze waits, until the user chooses their own. */
export const DEFAULT_SNOOZE_MIN = 10;
/** iOS keeps at most 64 pending local notifications per app. */
const MAX_REMINDERS = 60;
/** Water reminders are set this many days ahead at most; opening the app sets them afresh. */
const WATER_DAYS_AHEAD = 7;
/** A drink this close before a reminder time still counts as answering it. */
const DRINK_SLACK_MS = 5 * 60_000;
/** Kept on the phone, so Snooze works from a notification before the settings have loaded. */
const SNOOZE_KEY = 'af.reminders.snoozeMin';

/** The end-of-day "your report is ready" notification, shown at the report time. */
const REPORT = 'report';
const REPORT_CHANNEL = 'reports';
/** A meal not logged this long after its reminder gets one more, gentler nudge. */
const MEAL_FOLLOW_UP_MIN = 45;

/** Android tints the small icon with this, so each kind is told apart at a glance. */
const COLORS = { water: '#2F9BE0', meal: '#F2643D', medicine: '#1FA67A', report: '#7B5CE0' } as const;

// Buttons on the notification itself. Android shows at most three.
const WATER_ACTIONS = 'water-actions';
const REMIND_ACTIONS = 'remind-actions';
const MEDICINE_ACTIONS = 'medicine-actions';
const REPORT_ACTIONS = 'report-actions';
/** One set per meal, so the button can say "Track Lunch". */
const mealActions = (meal: MealType) => `meal-actions-${meal}`;
const DRANK = 'drank';
const SNOOZE = 'snooze';
const DONE = 'done';
const TRACK = 'track';
const SETTINGS = 'settings';
const VIEW_REPORT = 'view-report';

// The notifications module refuses to load in Expo Go on Android and has nothing to do on
// the web, so it is loaded only where it works. Everywhere else reminders are simply off.
const expoGo = Constants.executionEnvironment === ExecutionEnvironment.StoreClient;
let Notifications: typeof NotificationsModule | null = null;
if (Platform.OS !== 'web' && !(expoGo && Platform.OS === 'android')) {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Notifications = require('expo-notifications');
  } catch {
    Notifications = null;
  }
}

const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Every water reminder time of the day, from start to end at the chosen interval. */
export function reminderTimes(s: Pick<Settings, 'waterReminderStart' | 'waterReminderEnd' | 'waterReminderIntervalMin'>) {
  const start = toMinutes(s.waterReminderStart);
  const end = toMinutes(s.waterReminderEnd);
  const step = Math.max(15, s.waterReminderIntervalMin);
  const times: { hour: number; minute: number }[] = [];
  for (let t = start; t <= end && times.length < MAX_REMINDERS; t += step) {
    times.push({ hour: Math.floor(t / 60), minute: t % 60 });
  }
  return times;
}

interface Copy {
  title: string;
  body: string;
}

/** One of a few wordings, changing from day to day so the reminders do not go stale. */
function pick<T>(options: T[], at: Date, offset = 0): T {
  const day = Math.floor((at.getTime() - at.getTimezoneOffset() * 60_000) / 86_400_000);
  return options[(day + offset) % options.length];
}

const WATER_COPY: Copy[] = [
  { title: 'Have a glass of water now 💧', body: 'Add it to your logs when done 👉' },
  { title: 'Time for a water break 🥤', body: 'A few sips now keep your energy up. Tap +1 Glass when done 👉' },
  { title: 'Stay hydrated, stay sharp 💦', body: 'One glass gets you closer to today’s goal 🎯' },
  { title: 'Your body is asking for water 🚰', body: 'Drink a glass, then log it in one tap 👉' },
];

function waterCopy(style: ReminderStyle, at: Date, n: number): Copy {
  if (style === 'fake_call') return { title: 'Incoming call: Water 📞', body: 'Tap to answer.' };
  return pick(WATER_COPY, at, n);
}

export function initNotifications() {
  if (!Notifications) return;
  Notifications.setNotificationHandler({
    // With the app open, a call-style reminder opens the call screen, which does its own ringing.
    handleNotification: async n => ({
      shouldShowBanner: true,
      shouldShowList: true,
      shouldPlaySound: n.request.content.data?.style !== 'fake_call',
      shouldSetBadge: false,
    }),
  });
  // The buttons under a reminder. Logging the glass opens the app, so the day's total is seen to go up.
  const snooze = { identifier: SNOOZE, buttonTitle: 'Snooze', options: { opensAppToForeground: false } };
  const settings = { identifier: SETTINGS, buttonTitle: 'Edit settings', options: { opensAppToForeground: true } };
  const N = Notifications;
  N.setNotificationCategoryAsync(WATER_ACTIONS, [{ identifier: DRANK, buttonTitle: '+1 Glass', options: { opensAppToForeground: true } }, snooze, settings]).catch(() => {});
  for (const meal of MEALS) {
    N.setNotificationCategoryAsync(mealActions(meal.key), [{ identifier: TRACK, buttonTitle: `Track ${meal.label}`, options: { opensAppToForeground: true } }, snooze, settings]).catch(() => {});
  }
  N.setNotificationCategoryAsync(REPORT_ACTIONS, [{ identifier: VIEW_REPORT, buttonTitle: 'See report', options: { opensAppToForeground: true } }, settings]).catch(() => {});
  // Kept for reminders snoozed before the meal buttons came in.
  N.setNotificationCategoryAsync(REMIND_ACTIONS, [{ identifier: DONE, buttonTitle: 'Done', options: { opensAppToForeground: false } }, snooze]).catch(() => {});
  N.setNotificationCategoryAsync(MEDICINE_ACTIONS, [{ identifier: DONE, buttonTitle: 'Taken', options: { opensAppToForeground: false } }, snooze]).catch(() => {});
  // Made here as well as with the reminders: the server's test report push asks for it.
  if (Platform.OS === 'android') {
    N.setNotificationChannelAsync(REPORT_CHANNEL, { name: 'End-of-day report', importance: N.AndroidImportance.DEFAULT }).catch(() => {});
  }
}

/** The usual meal times, until the user sets their own. */
export const DEFAULT_MEAL_TIMES: MealTimes = { breakfast: '08:30', lunch: '13:00', snack: '17:00', dinner: '20:30' };

const MEALS: { key: MealType & keyof MealTimes; label: string; copy: Copy[] }[] = [
  {
    key: 'breakfast',
    label: 'Breakfast',
    copy: [
      { title: 'Good morning! Time for breakfast ☀️', body: 'A good breakfast sets up your whole day 🍳 Track it here 👉' },
      { title: 'Rise and dine 🥣', body: 'Start strong with some protein and fibre 🥚 Track your breakfast 👉' },
      { title: 'Don’t skip breakfast today 🌅', body: 'Fuel up for the morning, then log it in seconds 👉' },
    ],
  },
  {
    key: 'lunch',
    label: 'Lunch',
    copy: [
      { title: 'It’s lunch time 🍛', body: 'A balanced lunch keeps the afternoon slump away 💪 Track your lunch here 👉' },
      { title: 'Take a proper lunch break 🥗', body: 'Eat slowly and enjoy it. Then add it to your logs 👉' },
      { title: 'Hungry? Lunch is due 🍱', body: 'Half a plate of veggies is a great start 🥦 Track your lunch here 👉' },
    ],
  },
  {
    key: 'snack',
    label: 'Snack',
    copy: [
      { title: 'Snack time 🍎', body: 'A smart snack now keeps you from overeating at dinner 🥜 Track it here 👉' },
      { title: 'A little hungry? 🥤', body: 'Fruit, nuts or curd make a great evening snack. Log it 👉' },
      { title: 'Time for a healthy bite 🍌', body: 'Keep your energy steady till dinner. Track your snack 👉' },
    ],
  },
  {
    key: 'dinner',
    label: 'Dinner',
    copy: [
      { title: 'Have an early dinner for better sleep 🛌', body: 'A timely dinner can help you sleep well at night 🥗 Track your dinner here 👉' },
      { title: 'Dinner time 🍽️', body: 'Keep it light and finish the day on track. Log your dinner 👉' },
      { title: 'Wrap up your day with a good dinner 🌙', body: 'Some protein and veggies go a long way 🍲 Track your dinner here 👉' },
    ],
  },
];

/** The second nudge, for a meal still not logged a while after its reminder. */
const FOLLOW_UP_COPY = (label: string): Copy[] => [
  { title: `Did you have ${label.toLowerCase()}? 🤔`, body: 'Log it now so today’s numbers stay right 👉' },
  { title: `Don’t forget your ${label.toLowerCase()} 📝`, body: 'Tracking takes less than a minute. Tap to add it 👉' },
];

const REPORT_COPY: Copy[] = [
  { title: 'Your day is wrapped up 📊', body: 'See how today went: calories, protein, water and more 👉' },
  { title: 'Today’s report is ready ✨', body: 'Tap to see your day and a few tips for tomorrow 👉' },
  { title: 'How did today go? 📈', body: 'Your end-of-day report is waiting. Take a look 👉' },
];

/** The meals that have a reminder, with their time of day. */
export function mealReminderTimes(times: MealTimes) {
  return MEALS.flatMap(meal => {
    const time = times[meal.key];
    return time ? [{ ...meal, hour: Math.floor(toMinutes(time) / 60), minute: toMinutes(time) % 60 }] : [];
  });
}

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** The medicines that can be reminded of: a name and a proper time of day. */
export function medicineReminders(medicines: Medicine[]) {
  return medicines.filter(m => m.name.trim() !== '' && /^\d{2}:\d{2}$/.test(m.time));
}

/** One notification: every day at the same time, or once at `at`. */
interface Reminder {
  hour: number;
  minute: number;
  /** Set for a reminder that rings once, at this moment. */
  at?: Date;
  title: string;
  body: string;
  loud: boolean;
  channel: string;
  /** Which buttons it carries. */
  actions: string;
  /** Android: the colour of its small icon. */
  color: string;
  data: Record<string, string>;
}

/** What is known of today's meals, so a meal already logged gets no second nudge. */
export interface MealsSoFar {
  logged: MealType[];
}

/** What is known of today's water, so reminders follow what was drunk. */
export interface WaterSoFar {
  /** When water was last logged today, in ms; null when none was. */
  lastDrinkAt: number | null;
  goalMet: boolean;
}

/** The moments water is due over the coming days, leaving out what today's drinking has already answered. */
function waterMoments(settings: Settings, water: WaterSoFar | undefined, room: number, now = new Date()): Date[] {
  const times = reminderTimes(settings);
  const stepMs = Math.max(15, settings.waterReminderIntervalMin) * 60_000;
  // After a drink the next reminder waits a full interval; without one, anything still ahead today rings.
  const notBefore = Math.max(now.getTime() + 60_000, water?.lastDrinkAt ? water.lastDrinkAt + stepMs - DRINK_SLACK_MS : 0);
  const moments: Date[] = [];
  for (let day = 0; day < WATER_DAYS_AHEAD && moments.length < room; day++) {
    // Today's goal is met: nothing more today.
    if (day === 0 && water?.goalMet) continue;
    for (const { hour, minute } of times) {
      const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, hour, minute, 0, 0);
      if (at.getTime() < notBefore) continue;
      moments.push(at);
      if (moments.length >= room) break;
    }
  }
  return moments;
}

/**
 * Everything the settings ask for. Meals, medicines and the report first, so a long list of
 * water reminders never crowds them out.
 *
 * Meal and report reminders repeat every day by themselves, so they keep coming even when the
 * app is not opened for a while; their wording is picked afresh each time the app sets them.
 * A meal's second nudge is set for today and tomorrow only, and left out once the meal is logged.
 */
function remindersFor(settings: Settings, water?: WaterSoFar, meals?: MealsSoFar, now = new Date()): Reminder[] {
  const all: Reminder[] = [];
  const followUps: Reminder[] = [];
  if (settings.mealReminderEnabled) {
    const style = settings.mealReminderStyle ?? 'notification';
    const alarm = style === 'alarm';
    const sound = settings.mealReminderSound ?? true;
    for (const [n, meal] of mealReminderTimes(settings.mealTimes ?? DEFAULT_MEAL_TIMES).entries()) {
      const copy = pick(meal.copy, now, n);
      const actions = mealActions(meal.key);
      all.push({ hour: meal.hour, minute: meal.minute, ...copy, loud: alarm, channel: channelFor(alarm, sound, MEAL_CHANNEL), actions, color: COLORS.meal, data: { kind: MEAL, meal: meal.key, style } });
      // The second nudge is always a quiet one.
      for (let day = 0; day < 2; day++) {
        if (day === 0 && meals?.logged.includes(meal.key)) continue;
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + day, meal.hour, meal.minute + MEAL_FOLLOW_UP_MIN, 0, 0);
        if (at.getTime() < now.getTime() + 60_000) continue;
        followUps.push({
          hour: at.getHours(),
          minute: at.getMinutes(),
          at,
          ...pick(FOLLOW_UP_COPY(meal.label), at, n),
          loud: false,
          channel: channelFor(false, sound, MEAL_CHANNEL),
          actions,
          color: COLORS.meal,
          data: { kind: MEAL, meal: meal.key, style: 'notification', followUp: '1', date: ymd(at) },
        });
      }
    }
  }
  if (settings.dailyReportPush) {
    const at = toMinutes(hhmmOf(settings.dailyReportTime));
    all.push({
      hour: Math.floor(at / 60),
      minute: at % 60,
      ...pick(REPORT_COPY, now),
      loud: false,
      channel: REPORT_CHANNEL,
      actions: REPORT_ACTIONS,
      color: COLORS.report,
      data: { kind: REPORT },
    });
  }
  if (settings.medicineReminderEnabled) {
    const style = settings.medicineReminderStyle ?? 'notification';
    const alarm = style === 'alarm';
    const sound = settings.medicineReminderSound ?? true;
    for (const medicine of medicineReminders(settings.medicines ?? [])) {
      const at = toMinutes(medicine.time);
      all.push({
        hour: Math.floor(at / 60),
        minute: at % 60,
        title: 'Time for your medicine',
        body: medicine.name.trim(),
        loud: alarm,
        channel: channelFor(alarm, sound, MEDICINE_CHANNEL),
        actions: MEDICINE_ACTIONS,
        color: COLORS.medicine,
        data: { kind: MEDICINE, style },
      });
    }
  }
  // Today's second nudges come before water; tomorrow's after it, with room kept for them.
  const isToday = (r: Reminder) => !!r.at && ymd(r.at) === ymd(now);
  all.push(...followUps.filter(isToday));
  const later = followUps.filter(f => !isToday(f));
  if (settings.waterReminderEnabled) {
    const style = settings.waterReminderStyle;
    // A call rings with the alarm tone too, until it is answered.
    const alarm = style !== 'notification';
    const sound = settings.waterReminderSound ?? true;
    const room = MAX_REMINDERS - all.length - later.length;
    for (const [n, at] of waterMoments(settings, water, Math.max(0, room), now).entries()) {
      all.push({ hour: at.getHours(), minute: at.getMinutes(), at, ...waterCopy(style, at, n), loud: alarm, channel: channelFor(alarm, sound, CHANNEL), actions: WATER_ACTIONS, color: COLORS.water, data: { kind: WATER, style } });
    }
  }
  all.push(...later);
  return all.slice(0, MAX_REMINDERS);
}

/** "21:00:00" or "21:00" as "21:00". */
const hhmmOf = (time: string) => time.slice(0, 5);

/** Where a reminder goes: on Android a channel's sound is fixed, so a silent reminder needs a silent channel. */
function channelFor(alarm: boolean, sound: boolean, quiet: string) {
  if (!sound) return alarm ? SILENT_ALARM_CHANNEL : SILENT_CHANNEL;
  return alarm ? ALARM_CHANNEL : quiet;
}

/** What a reminder plays: iOS takes the tone from here; Android takes it from the channel. */
const soundOf = (channel: string) => (SILENT_CHANNELS.has(channel) ? false : channel === ALARM_CHANNEL ? ALARM_SOUND : true);

export type SyncResult = 'off' | 'scheduled' | 'denied' | 'unsupported';

const OURS = new Set([WATER, MEAL, MEDICINE, REPORT]);
const isOurs = (data: Record<string, unknown> | null | undefined) => typeof data?.kind === 'string' && OURS.has(data.kind);

async function makeChannels(N: typeof NotificationsModule) {
  if (Platform.OS !== 'android') return;
  await N.setNotificationChannelAsync(MEAL_CHANNEL, { name: 'Meal reminders', importance: N.AndroidImportance.DEFAULT });
  await N.setNotificationChannelAsync(MEDICINE_CHANNEL, { name: 'Medicine reminders', importance: N.AndroidImportance.HIGH });
  await N.setNotificationChannelAsync(CHANNEL, { name: 'Water reminders', importance: N.AndroidImportance.DEFAULT });
  await N.setNotificationChannelAsync(REPORT_CHANNEL, { name: 'End-of-day report', importance: N.AndroidImportance.DEFAULT });
  await N.setNotificationChannelAsync(ALARM_CHANNEL, {
    name: 'Alarms',
    importance: N.AndroidImportance.MAX,
    sound: ALARM_SOUND,
    audioAttributes: { usage: N.AndroidAudioUsage.ALARM, contentType: N.AndroidAudioContentType.SONIFICATION },
    vibrationPattern: [0, 700, 400, 700, 400, 700, 400, 700, 400, 700, 400, 700, 400, 700, 400, 700],
    lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
  });
  await N.setNotificationChannelAsync(SILENT_CHANNEL, { name: 'Silent reminders', importance: N.AndroidImportance.HIGH, sound: null });
  await N.setNotificationChannelAsync(SILENT_ALARM_CHANNEL, {
    name: 'Silent alarms and calls',
    importance: N.AndroidImportance.MAX,
    sound: null,
    vibrationPattern: [0, 700, 400, 700, 400, 700, 400, 700, 400, 700, 400, 700, 400, 700, 400, 700],
    lockscreenVisibility: N.AndroidNotificationVisibility.PUBLIC,
  });
  // The channel that rang the 20-second tone, from before alarms rang for two minutes.
  await N.deleteNotificationChannelAsync(OLD_ALARM_CHANNEL).catch(() => {});
  await N.deleteNotificationChannelAsync(OLD_LOUD_CHANNEL).catch(() => {});
}

// One run at a time: two overlapping would each cancel and set, and leave doubles behind.
let syncQueue: Promise<unknown> = Promise.resolve();

/**
 * Replaces every scheduled reminder with ones matching the settings and, for water, what has
 * been drunk today. With `ask`, the phone's permission question is shown if it is needed;
 * without it (the quiet refresh when the app opens or water is logged) nothing is asked.
 */
export function syncReminders(settings: Settings, opts: SyncOptions = {}): Promise<SyncResult> {
  const run = syncQueue.then(() => syncNow(settings, opts));
  syncQueue = run.catch(() => {});
  return run;
}

interface SyncOptions {
  ask?: boolean;
  water?: WaterSoFar;
  meals?: MealsSoFar;
}

async function syncNow(settings: Settings, { ask = false, water, meals }: SyncOptions): Promise<SyncResult> {
  const N = Notifications;
  if (!N) return 'unsupported';
  AsyncStorage.setItem(SNOOZE_KEY, String(settings.reminderSnoozeMin ?? DEFAULT_SNOOZE_MIN)).catch(() => {});

  const existing = await N.getAllScheduledNotificationsAsync();
  // A snoozed reminder is the user's own doing and stays, except a water one once water has been drunk.
  const stale = existing.filter(n => isOurs(n.content.data) && (n.content.data?.snoozed !== '1' || (n.content.data?.kind === WATER && !!water?.lastDrinkAt)));
  await Promise.all(stale.map(n => N.cancelScheduledNotificationAsync(n.identifier)));
  const reminders = remindersFor(settings, water, meals);
  if (reminders.length === 0) return 'off';

  let permission = await N.getPermissionsAsync();
  if (!permission.granted && ask && permission.canAskAgain) permission = await N.requestPermissionsAsync();
  if (!permission.granted) return 'denied';
  await makeChannels(N);

  for (const r of reminders) {
    await N.scheduleNotificationAsync({
      content: {
        title: r.title,
        body: r.body,
        sound: soundOf(r.channel),
        priority: r.loud ? N.AndroidNotificationPriority.MAX : N.AndroidNotificationPriority.DEFAULT,
        color: r.color,
        categoryIdentifier: r.actions,
        data: { ...r.data, channel: r.channel, actions: r.actions, color: r.color },
      },
      trigger: r.at
        ? { type: N.SchedulableTriggerInputTypes.DATE, date: r.at, channelId: r.channel }
        : { type: N.SchedulableTriggerInputTypes.DAILY, hour: r.hour, minute: r.minute, channelId: r.channel },
    });
  }
  return 'scheduled';
}

/** Takes down water reminders already on the screen: called when water is logged, which answers them. */
export async function clearShownWaterReminders(): Promise<void> {
  const N = Notifications;
  if (!N) return;
  try {
    const shown = await N.getPresentedNotificationsAsync();
    await Promise.all(shown.filter(n => n.request.content.data?.kind === WATER).map(n => N.dismissNotificationAsync(n.request.identifier)));
  } catch {
    // Nothing was showing.
  }
}

/** Takes down a meal's reminders already on the screen: called when that meal is logged. */
export async function clearShownMealReminders(meal: MealType): Promise<void> {
  const N = Notifications;
  if (!N) return;
  try {
    const shown = await N.getPresentedNotificationsAsync();
    await Promise.all(shown.filter(n => n.request.content.data?.kind === MEAL && n.request.content.data?.meal === meal).map(n => N.dismissNotificationAsync(n.request.identifier)));
  } catch {
    // Nothing was showing.
  }
}

/** Takes down a call-style reminder still on the screen, and its ringing with it: the call screen is up and rings by itself. */
export async function clearShownCalls(): Promise<void> {
  const N = Notifications;
  if (!N) return;
  try {
    const shown = await N.getPresentedNotificationsAsync();
    await Promise.all(shown.filter(n => n.request.content.data?.style === 'fake_call').map(n => N.dismissNotificationAsync(n.request.identifier)));
  } catch {
    // Nothing was showing.
  }
}

/** Rings the same reminder again after the user's snooze time. */
async function snooze(notification: NotificationsModule.Notification): Promise<void> {
  const N = Notifications;
  if (!N) return;
  const { title, body, data } = notification.request.content;
  const saved = Number(await AsyncStorage.getItem(SNOOZE_KEY).catch(() => null));
  const minutes = saved >= 1 ? saved : DEFAULT_SNOOZE_MIN;
  const channel = typeof data?.channel === 'string' ? data.channel : CHANNEL;
  await N.scheduleNotificationAsync({
    content: {
      title: title ?? 'Reminder',
      body: body ?? '',
      sound: soundOf(channel),
      priority: N.AndroidNotificationPriority.MAX,
      color: typeof data?.color === 'string' ? data.color : undefined,
      categoryIdentifier: typeof data?.actions === 'string' ? data.actions : undefined,
      data: { ...data, snoozed: '1' },
    },
    trigger: { type: N.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: minutes * 60, channelId: channel },
  });
}

/** A notice shown at once, e.g. that a forgotten walk was ended. Silent where notifications are not allowed. */
export async function notifyNow(title: string, body: string): Promise<void> {
  const N = Notifications;
  if (!N) return;
  try {
    if (!(await N.getPermissionsAsync()).granted) return;
    await N.scheduleNotificationAsync({ content: { title, body, sound: true }, trigger: null });
  } catch {
    // Only a notice.
  }
}

/** The one notice for a timed fast: setting it again replaces it. Not a reminder, so the sync above leaves it alone. */
const FAST_DONE = 'fast-done';
const FAST_CHANNEL = 'fasting';

/**
 * Tells the user when their timed fast reaches its goal. Asks for permission if it can, and is
 * silent where notifications are not allowed: the fast itself does not depend on it.
 */
export async function scheduleFastDone(at: Date, hours: number): Promise<void> {
  const N = Notifications;
  if (!N || at.getTime() <= Date.now()) return;
  try {
    let permission = await N.getPermissionsAsync();
    if (!permission.granted && permission.canAskAgain) permission = await N.requestPermissionsAsync();
    if (!permission.granted) return;
    if (Platform.OS === 'android') {
      await N.setNotificationChannelAsync(FAST_CHANNEL, { name: 'Fasting', importance: N.AndroidImportance.HIGH });
    }
    await N.scheduleNotificationAsync({
      identifier: FAST_DONE,
      content: {
        title: `${hours}-hour fast complete 🎉`,
        body: 'You reached your fasting goal. Break it gently, and log what you eat.',
        sound: true,
        data: { kind: 'fast' },
      },
      trigger: { type: N.SchedulableTriggerInputTypes.DATE, date: at, channelId: FAST_CHANNEL },
    });
  } catch {
    // Only a notice.
  }
}

/** Takes back the notice of a timed fast that was ended or removed early. */
export async function cancelFastDone(): Promise<void> {
  try {
    await Notifications?.cancelScheduledNotificationAsync(FAST_DONE);
  } catch {
    // Nothing was set.
  }
}

const isMealType = (v: unknown): v is MealType => typeof v === 'string' && MEALS.some(m => m.key === v);

/** Where a notification should take the user, or null if it is not one of ours. */
function reminderRoute(notification: NotificationsModule.Notification): string | null {
  const data = notification.request.content.data;
  // The server's end-of-day push.
  if (data?.type === 'daily_report' && typeof data.date === 'string') return `/report?date=${data.date}`;
  // The phone's own end-of-day notice: the report of the day it rang on.
  if (data?.kind === REPORT) return `/report?date=${ymd(new Date(notification.date || Date.now()))}`;
  // A meal reminder opens the screen where the meal is logged, with that meal chosen.
  if (data?.kind === MEAL) {
    if (isMealType(data.meal)) draftStore.start({ mealType: data.meal });
    return '/log';
  }
  if (data?.kind !== WATER) return null;
  return data.style === 'fake_call' ? '/call' : '/water';
}

/**
 * Calls `open` with the screen a reminder should show: when one is tapped, and for the
 * call-style reminder as soon as it arrives. `drank` is called when the user answers a water
 * reminder with its "I drank a glass" button. Returns the function that stops listening.
 */
export function onReminder(open: (route: string) => void, drank: () => void): () => void {
  const N = Notifications;
  if (!N) return () => {};
  // In the foreground only the call-style reminder takes over the screen.
  const received = N.addNotificationReceivedListener(n => {
    if (reminderRoute(n) === '/call') open('/call');
    // An alarm or a call that nobody answers is taken down again, not left standing.
    const data = n.request.content.data;
    if (isOurs(data) && typeof data?.style === 'string' && data.style !== 'notification') {
      setTimeout(() => N.dismissNotificationAsync(n.request.identifier).catch(() => {}), LOUD_REMINDER_MS);
    }
  });
  const answered = (r: NotificationsModule.NotificationResponse) => {
    const id = r.notification.request.identifier;
    if (r.actionIdentifier === SNOOZE) {
      snooze(r.notification).catch(() => {});
      N.dismissNotificationAsync(id).catch(() => {});
      return;
    }
    if (r.actionIdentifier === DONE) {
      N.dismissNotificationAsync(id).catch(() => {});
      return;
    }
    if (r.actionIdentifier === SETTINGS) {
      N.dismissNotificationAsync(id).catch(() => {});
      open('/reminders');
      return;
    }
    if (r.actionIdentifier === DRANK) {
      N.dismissNotificationAsync(id).catch(() => {});
      drank();
      open('/water');
      return;
    }
    // "Track Lunch", "See report" and a tap on the notification itself all open its screen.
    const route = reminderRoute(r.notification);
    if (route) {
      if (r.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER) N.dismissNotificationAsync(id).catch(() => {});
      open(route);
    }
  };
  const tapped = N.addNotificationResponseReceivedListener(answered);
  // A button pressed while the app was closed: the answer is waiting here when it starts.
  N.getLastNotificationResponseAsync()
    .then(last => {
      if (last && last.actionIdentifier !== N.DEFAULT_ACTION_IDENTIFIER && Date.now() - last.notification.date < LOUD_REMINDER_MS * 5) {
        answered(last);
        N.clearLastNotificationResponseAsync?.().catch(() => {});
      }
    })
    .catch(() => {});
  return () => {
    received.remove();
    tapped.remove();
  };
}

// ── push token (for the server's end-of-day report) ──

let pushToken: string | null = null;
/** Who this phone was last registered for, in this run of the app. */
let registeredFor: string | null = null;

/** What the server was last told: which user this phone's token belongs to, and when. */
const PUSH_SENT_KEY = 'af.push.sent';
/** Told again this often even when nothing changed, so the server knows the phone is still in use. */
const PUSH_RESEND_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Registers this device for server push, for the user now signed in. The server is told when
 * the token or the user is new to it, and once a week besides; not at every start.
 * Does nothing on web, simulators, or before EAS is set up.
 */
export async function registerPushToken(userId: string): Promise<void> {
  if (!Notifications || !Device.isDevice || registeredFor === userId) return;
  const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId) return;
  try {
    const permission = await Notifications.getPermissionsAsync();
    if (!permission.granted) return;
    pushToken = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    const mark = `${userId}|${pushToken}`;
    const sent = JSON.parse((await AsyncStorage.getItem(PUSH_SENT_KEY).catch(() => null)) ?? 'null') as { mark: string; at: number } | null;
    if (sent?.mark !== mark || Date.now() - sent.at > PUSH_RESEND_MS) {
      await api.put('/settings/push-token', { token: pushToken, platform: Platform.OS });
      await AsyncStorage.setItem(PUSH_SENT_KEY, JSON.stringify({ mark, at: Date.now() })).catch(() => {});
    }
    registeredFor = userId;
  } catch {
    registeredFor = null; // Retried on the next launch.
  }
}

export async function unregisterPushToken(): Promise<void> {
  registeredFor = null;
  await AsyncStorage.removeItem(PUSH_SENT_KEY).catch(() => {});
  if (!pushToken) return;
  const token = pushToken;
  pushToken = null;
  await api.delete('/settings/push-token', { token }).catch(() => {});
}
