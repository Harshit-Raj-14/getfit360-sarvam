import { eq } from 'drizzle-orm';
import { db, Executor } from '../../db/client';
import { pushTokens, userSettings } from '../../db/schema';

const settingsColumns = {
  waterGoalMl: userSettings.waterGoalMl,
  waterReminderEnabled: userSettings.waterReminderEnabled,
  waterReminderIntervalMin: userSettings.waterReminderIntervalMin,
  waterReminderStart: userSettings.waterReminderStart,
  waterReminderEnd: userSettings.waterReminderEnd,
  waterReminderStyle: userSettings.waterReminderStyle,
  waterReminderSound: userSettings.waterReminderSound,
  mealReminderEnabled: userSettings.mealReminderEnabled,
  mealReminderStyle: userSettings.mealReminderStyle,
  mealReminderSound: userSettings.mealReminderSound,
  mealTimes: userSettings.mealTimes,
  medicineReminderEnabled: userSettings.medicineReminderEnabled,
  medicineReminderStyle: userSettings.medicineReminderStyle,
  medicineReminderSound: userSettings.medicineReminderSound,
  medicines: userSettings.medicines,
  reminderSnoozeMin: userSettings.reminderSnoozeMin,
  dailyReportEmail: userSettings.dailyReportEmail,
  dailyReportPush: userSettings.dailyReportPush,
  dailyReportTime: userSettings.dailyReportTime,
  reportFormat: userSettings.reportFormat,
};

export type SettingsUpdate = Partial<Omit<typeof userSettings.$inferInsert, 'userId' | 'updatedAt'>>;

/** Settings exist for every user: the row is created with defaults on first use. */
export async function getSettings(userId: string, ex: Executor = db) {
  const [settings] = await ex.select(settingsColumns).from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
  return settings ?? createSettings(userId, ex);
}

/** The first read for a user: makes their row. Two first reads at once both end up with the one row. */
async function createSettings(userId: string, ex: Executor = db) {
  await ex.insert(userSettings).values({ userId }).onConflictDoNothing();
  const [settings] = await ex.select(settingsColumns).from(userSettings).where(eq(userSettings.userId, userId)).limit(1);
  return settings;
}

/** The user's water goal, for a caller that read it as null because the settings row is not there yet. */
export async function waterGoalMl(userId: string, read: number | null): Promise<number> {
  return read ?? (await createSettings(userId)).waterGoalMl;
}

export async function updateSettings(userId: string, update: SettingsUpdate, ex: Executor = db) {
  if (Object.keys(update).length === 0) return getSettings(userId, ex);
  const [settings] = await ex
    .insert(userSettings)
    .values({ userId, ...update })
    .onConflictDoUpdate({ target: userSettings.userId, set: { ...update, updatedAt: new Date() } })
    .returning(settingsColumns);
  return settings;
}

/** A device token belongs to whoever is signed in on that device now. */
export async function registerPushToken(userId: string, token: string, platform: 'ios' | 'android') {
  await db
    .insert(pushTokens)
    .values({ userId, token, platform })
    .onConflictDoUpdate({ target: pushTokens.token, set: { userId, platform, lastSeenAt: new Date() } });
}

export async function removePushToken(token: string) {
  await db.delete(pushTokens).where(eq(pushTokens.token, token));
}
