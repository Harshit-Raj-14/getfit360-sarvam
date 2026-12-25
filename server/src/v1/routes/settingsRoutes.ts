import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { getSettings, registerPushToken, removePushToken, updateSettings } from '../services/settingsService';

const localTime = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, 'Use HH:MM');

const mealTime = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM')
  .nullable();

/** At most this many medicines: each is one reminder a day, and a phone keeps only so many. */
const MAX_MEDICINES = 12;
const medicine = z.object({
  name: z.string().trim().min(1).max(60),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use HH:MM'),
});

const settingsSchema = z
  .object({
    waterGoalMl: z.number().int().min(250).max(10000),
    waterReminderEnabled: z.boolean(),
    waterReminderIntervalMin: z.number().int().min(15).max(720),
    waterReminderStart: localTime,
    waterReminderEnd: localTime,
    waterReminderStyle: z.enum(['notification', 'alarm', 'fake_call']),
    waterReminderSound: z.boolean(),
    mealReminderEnabled: z.boolean(),
    mealReminderStyle: z.enum(['notification', 'alarm']),
    mealReminderSound: z.boolean(),
    // All four are sent together; null switches that meal's reminder off.
    mealTimes: z.object({ breakfast: mealTime, lunch: mealTime, snack: mealTime, dinner: mealTime }).strict(),
    medicineReminderEnabled: z.boolean(),
    medicineReminderStyle: z.enum(['notification', 'alarm']),
    medicineReminderSound: z.boolean(),
    // The whole list is sent each time.
    medicines: z.array(medicine).max(MAX_MEDICINES),
    reminderSnoozeMin: z.number().int().min(1).max(120),
    dailyReportEmail: z.boolean(),
    dailyReportPush: z.boolean(),
    dailyReportTime: localTime,
    reportFormat: z.enum(['image', 'pdf']),
  })
  .partial();

const pushTokenSchema = z.object({
  token: z.string().min(10).max(500),
  platform: z.enum(['ios', 'android']),
});

const router = Router();
router.use(requireAuth());

router.get('/', async (req, res) => {
  res.json({ data: await getSettings(authContext(req).user.id) });
});

router.patch('/', async (req, res) => {
  const update = parse(settingsSchema, req.body);
  res.json({ data: await updateSettings(authContext(req).user.id, update) });
});

// The app registers its push token after sign-in and removes it at sign-out.
router.put('/push-token', async (req, res) => {
  const { token, platform } = parse(pushTokenSchema, req.body);
  await registerPushToken(authContext(req).user.id, token, platform);
  res.json({ data: { registered: true } });
});

router.delete('/push-token', async (req, res) => {
  const { token } = parse(pushTokenSchema.pick({ token: true }), req.body);
  await removePushToken(token);
  res.json({ data: { registered: false } });
});

export default router;
