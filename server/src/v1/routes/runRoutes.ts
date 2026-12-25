import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { mapLimiter } from '../../auth/middleware/rateLimit';
import { RUN_KINDS } from '../../lib/runKinds';
import { parse } from '../../lib/validation';
import { day, id, idParams } from '../schemas';
import { googleMapAvailable, mapAvailable, runMapImage } from '../services/runMapService';
import { deleteRun, getRun, listRuns, saveRun } from '../services/runService';

const SECONDS_IN_A_DAY = 24 * 60 * 60;
/** The app thins a route to about 600 points before sending it. */
const MAX_ROUTE_POINTS = 1000;

const point = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  t: z.number().int().min(0),
  seg: z.number().int().min(0).max(10000),
  // Height above sea level, when the phone gave one. Below the Dead Sea and above Everest is a bad reading.
  alt: z.number().min(-500).max(9000).optional(),
});

// The app measures the run; the server stores what it is sent.
const runSchema = z.object({
  id,
  title: z.string().trim().min(1).max(100),
  startedAt: z.iso.datetime(),
  logDate: day,
  distanceM: z.number().int().min(1).max(1_000_000),
  durationS: z.number().int().min(1).max(SECONDS_IN_A_DAY),
  caloriesKcal: z.number().min(0).max(20000),
  route: z.array(point).min(1).max(MAX_ROUTE_POINTS),
  kind: z.enum(RUN_KINDS).optional(),
  // Counted and measured by the phone; left out when it could not.
  steps: z.number().int().min(0).max(200_000).optional(),
  elevationGainM: z.number().int().min(0).max(20_000).optional(),
  maxSpeedKmh: z.number().min(0).max(150).optional(),
  maxElevationM: z.number().int().min(-500).max(9000).optional(),
});
// Where the map is centred, how close, and how many pixels: the app works these out from the route.
const mapSchema = z.object({
  lat: z.coerce.number().min(-85).max(85),
  lng: z.coerce.number().min(-180).max(180),
  zoom: z.coerce.number().min(0).max(22),
  width: z.coerce.number().int().min(50).max(1280),
  height: z.coerce.number().int().min(50).max(1280),
  // Drawn streets and paths, or photographs of the ground from above.
  style: z.enum(['outdoors', 'satellite']).default('outdoors'),
});
const listSchema = z.object({ limit: z.coerce.number().int().min(1).max(100).optional() });

const router = Router();
router.use(requireAuth());

router.get('/', async (req, res) => {
  const { limit } = parse(listSchema, req.query);
  res.json({ data: await listRuns(authContext(req).user.id, limit) });
});

// available: Mapbox map pictures (no key, or switched off: the app does not offer them).
// google: the app may show its live Google map. Both are switched in system_properties.
router.get('/map/status', async (_req, res) => {
  const [available, google] = await Promise.all([mapAvailable(), googleMapAvailable()]);
  res.json({ data: { available, google } });
});

router.get('/map', mapLimiter, async (req, res) => {
  res.json({ data: { image: await runMapImage(parse(mapSchema, req.query)) } });
});

router.get('/:id', async (req, res) => {
  const { id: runId } = parse(idParams, req.params);
  res.json({ data: await getRun(authContext(req).user.id, runId) });
});

// Also how a run is renamed: the same id again changes only its title.
router.post('/', async (req, res) => {
  const input = parse(runSchema, req.body);
  res.status(201).json({ data: await saveRun(authContext(req).user.id, input) });
});

router.delete('/:id', async (req, res) => {
  const { id: runId } = parse(idParams, req.params);
  await deleteRun(authContext(req).user.id, runId);
  res.json({ data: { deleted: true } });
});

export default router;
