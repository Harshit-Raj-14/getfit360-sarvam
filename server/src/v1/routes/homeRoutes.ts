import { Router } from 'express';
import { z } from 'zod';
import { enabledProviders } from '../../ai/registry';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { meOf } from '../../auth/services/userService';
import { parse } from '../../lib/validation';
import { day } from '../schemas';
import { getDay } from '../services/dashboardService';
import { getActiveDay } from '../services/mealPlanService';
import { getFeatures, getPicks } from '../services/pickService';
import { googleMapAvailable, mapAvailable } from '../services/runMapService';
import { getSettings } from '../services/settingsService';
import { getWaterDay } from '../services/waterService';
import { latestWeightKg } from '../services/weightService';

const router = Router();
router.use(requireAuth());

// Everything the app asks for as it opens, in one answer instead of nine. Each part is
// exactly what its own route returns, made by the same function, so the app can file each
// under the name it already uses:
//   me            GET /auth/me
//   day           GET /dashboard/today
//   water         GET /water?date=
//   settings      GET /settings
//   planToday     GET /meal-plans/active/today
//   picks         GET /picks/today?date=
//   features      GET /picks/features
//   aiAvailable   GET /ai/status
//   mapAvailable, googleMapAvailable  GET /runs/map/status
// `date` is the day on the phone, as the app sends it to the water and picks routes.
router.get('/', async (req, res) => {
  const { date } = parse(z.object({ date: day }), req.query);
  const { user, accountState } = authContext(req);
  const [providers, mapbox, google] = await Promise.all([enabledProviders(), mapAvailable(), googleMapAvailable()]);
  const available = { aiAvailable: providers.size > 0, mapAvailable: mapbox, googleMapAvailable: google };

  // Someone still onboarding has nothing to show yet: only who they are.
  if (!accountState.onboardingCompleted) {
    const me = await meOf(user, accountState);
    res.json({ data: { me, date, day: null, water: null, settings: null, planToday: null, picks: null, features: null, latestWeightKg: null, ...available } });
    return;
  }

  const features = getFeatures();
  const [me, today, water, settings, planToday, switches, picks, weightKg] = await Promise.all([
    meOf(user, accountState),
    getDay(user.id),
    getWaterDay(user.id, date),
    getSettings(user.id),
    getActiveDay(user.id),
    features,
    features.then(known => getPicks(user.id, date, known)),
    latestWeightKg(user.id),
  ]);
  res.json({ data: { me, date, day: today, water, settings, planToday, picks, features: switches, latestWeightKg: weightKg, ...available } });
});

export default router;
