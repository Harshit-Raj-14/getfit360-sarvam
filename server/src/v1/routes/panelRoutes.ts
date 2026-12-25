import { Request, Router } from 'express';
import { z } from 'zod';
import { authLimiter } from '../../auth/middleware/rateLimit';
import { PRODUCT_CATEGORIES } from '../../lib/productLookup';
import { deleteProperty, describeProperties, ENVIRONMENT_NAME, PROPERTY_KEYS, setProperty } from '../../lib/properties';
import { parse } from '../../lib/validation';
import {
  audit,
  can,
  decoyPasswordSignIn,
  describe,
  getOrgCode,
  listAudit,
  orgMatches,
  PANEL_ROLES,
  panelGoogleClientId,
  panelUser,
  requirePanelUser,
  setOrgCode,
  signInWithGoogle,
} from '../../panel/panelAuth';
import { idParams, mealType, nutrientFields, profileFields } from '../schemas';
import {
  addTeamMember,
  createCatalogueFood,
  deleteCatalogueFood,
  getUserDetail,
  importByBarcode,
  listCatalogue,
  listTeam,
  listUsers,
  setUserSuspended,
  updateCatalogueFood,
  updateTeamMember,
} from '../services/panelService';
import { listFoodPhotos, PHOTO_STATUSES, reviewFoodPhoto } from '../services/foodPhotoService';
import { deletePick, FEATURE_KEYS, listPicks, PICK_KINDS, readFeatures, setFeature, setPick } from '../services/pickService';
import { updateProfile } from '../services/profileService';

// The control panel's API. Its users are cp_users, not the app's; each route names the
// permission it needs and every change is written to the panel's audit log.

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');
const barcode = z.string().regex(/^\d{8,14}$/, 'Not a product barcode');
const paging = { limit: z.coerce.number().int().min(1).max(100).default(50), offset: z.coerce.number().int().min(0).default(0) };
const org = z.string().trim().min(1).max(100);

const foodSchema = z.object({
  name: z.string().trim().min(1).max(200),
  brand: z.string().trim().max(100).nullish(),
  barcode: barcode.nullish(),
  servingQty: z.number().positive().max(100000).default(1),
  servingUnit: z.string().trim().min(1).max(50),
  servingGrams: z.number().positive().max(100000).nullish(),
  ...nutrientFields,
  saturatedFatG: z.number().min(0).max(2000).nullish(),
  isBeverage: z.boolean().default(false),
  fruitVegPct: z.number().int().min(0).max(100).nullish(),
  nutriGrade: z.enum(['A', 'B', 'C', 'D', 'E']).nullish(),
  category: z.enum(PRODUCT_CATEGORIES).nullish(),
  novaGroup: z.number().int().min(1).max(4).nullish(),
  additives: z.array(z.string().trim().min(2).max(12)).max(40).nullish(),
  ingredients: z.string().trim().max(2000).nullish(),
  imageUrl: z.string().url().max(500).startsWith('https://').nullish(),
  mealTypes: z.array(mealType).max(4).nullish(),
  dietType: z.enum(['vegan', 'veg', 'egg', 'nonveg']).nullish(),
});

// No defaults on update: a field that is not sent stays as it is.
const foodUpdateSchema = z
  .object({
    ...foodSchema.shape,
    servingQty: z.number().positive().max(100000),
    proteinG: z.number().min(0).max(2000),
    carbsG: z.number().min(0).max(5000),
    fatG: z.number().min(0).max(2000),
    isBeverage: z.boolean(),
  })
  .partial();

const log = (req: Request, action: string, target?: string | null, detail?: Record<string, unknown>) =>
  audit({ user: panelUser(req), action, target, detail, ip: req.ip ?? null });

const router = Router();

// ── signing in (no session yet) ──

router.use('/auth', authLimiter);

// What the sign-in page shows once an organisation is typed. Every organisation gets the
// username and password box; only the right one is also told how to offer Google.
router.post('/auth/org', async (req, res) => {
  const { org: name } = parse(z.object({ org }), req.body);
  res.json({ data: { password: true, googleClientId: (await orgMatches(name)) ? panelGoogleClientId() : null } });
});

router.post('/auth/google', async (req, res) => {
  const { org: name, idToken } = parse(z.object({ org, idToken: z.string().min(1).max(5000) }), req.body);
  res.json({ data: await signInWithGoogle(name, idToken, req.ip ?? null) });
});

router.post('/auth/password', async (req, res) => {
  const { username } = parse(z.object({ org, username: z.string().max(200), password: z.string().max(200) }), req.body);
  await decoyPasswordSignIn(username, req.ip ?? null);
  res.status(401).end();
});

// ── everything else needs a panel user ──

router.use(requirePanelUser);

router.get('/me', (req, res) => {
  res.json({ data: describe(panelUser(req)) });
});

// ── app accounts ──

router.get('/users', can('accounts.view'), async (req, res) => {
  const opts = parse(z.object({ search: z.string().max(100).optional(), ...paging }), req.query);
  res.json({ data: await listUsers(opts) });
});

router.get('/users/:id', can('accounts.view'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  res.json({ data: await getUserDetail(id) });
});

// Correcting a profile for a user who cannot do it themselves.
router.patch('/users/:id/profile', can('accounts.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  const change = parse(z.object(profileFields).partial(), req.body);
  const profile = await updateProfile(id, change);
  await log(req, 'account.profile_update', id, { fields: Object.keys(change) });
  res.json({ data: profile });
});

router.post('/users/:id/suspend', can('accounts.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  const { reason } = parse(z.object({ reason: z.string().trim().max(500).optional() }), req.body);
  await setUserSuspended(id, true, reason ?? null);
  await log(req, 'account.suspend', id, reason ? { reason } : undefined);
  res.json({ data: { status: 'suspended' } });
});

router.post('/users/:id/reactivate', can('accounts.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  await setUserSuspended(id, false, null);
  await log(req, 'account.reactivate', id);
  res.json({ data: { status: 'active' } });
});

// ── catalogue ──

router.get('/foods', can('catalogue.view'), async (req, res) => {
  const opts = parse(
    z.object({ search: z.string().max(100).optional(), kind: z.enum(['all', 'packaged', 'basic']).default('all'), ...paging }),
    req.query,
  );
  res.json({ data: await listCatalogue(opts) });
});

router.post('/foods', can('catalogue.edit'), async (req, res) => {
  const food = await createCatalogueFood(parse(foodSchema, req.body));
  await log(req, 'catalogue.create', food.id, { name: food.name, barcode: food.barcode });
  res.status(201).json({ data: food });
});

router.post('/foods/import', can('catalogue.edit'), async (req, res) => {
  const { barcode: code } = parse(z.object({ barcode }), req.body);
  const food = await importByBarcode(code);
  await log(req, 'catalogue.import', food.id, { name: food.name, barcode: code });
  res.status(201).json({ data: food });
});

router.patch('/foods/:id', can('catalogue.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  const change = parse(foodUpdateSchema, req.body);
  const food = await updateCatalogueFood(id, change);
  await log(req, 'catalogue.update', id, { name: food.name, fields: Object.keys(change) });
  res.json({ data: food });
});

router.delete('/foods/:id', can('catalogue.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  await deleteCatalogueFood(id);
  await log(req, 'catalogue.delete', id);
  res.json({ data: { deleted: true } });
});

// ── photos users sent in for foods that have none ──

router.get('/photos', can('catalogue.view'), async (req, res) => {
  const { status, limit, offset } = parse(z.object({ status: z.enum(PHOTO_STATUSES).default('pending'), ...paging }), req.query);
  res.json({ data: await listFoodPhotos(status, limit, offset) });
});

// Approved: the photo becomes the food's picture in the app. Rejected: it is deleted.
router.post('/photos/:id/approve', can('catalogue.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  const done = await reviewFoodPhoto(id, true);
  await log(req, 'photo.approve', id, { foodId: done.foodId });
  res.json({ data: done });
});

router.post('/photos/:id/reject', can('catalogue.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  const done = await reviewFoodPhoto(id, false);
  await log(req, 'photo.reject', id, { foodId: done.foodId });
  res.json({ data: done });
});

// ── picks of the day (anyone on the team can see the schedule) ──

const pickKey = z.object({ kind: z.enum(PICK_KINDS), date: day });
// Only YouTube: the app opens the link and shows the video's own picture.
const youtubeUrl = z
  .string()
  .trim()
  .max(300)
  .regex(/^https:\/\/(www\.|m\.)?(youtube\.com\/(watch\?v=|shorts\/)|youtu\.be\/)[\w-]{6,}/, 'Paste a YouTube link');

// Where a product can be bought. Any shop, but only a secure web address: the app opens it as it is.
const buyUrl = z.string().trim().max(500).regex(/^https:\/\/[^\s/]+\.\S+$/, 'Paste a link that starts with https://');

router.get('/picks', async (req, res) => {
  const { from, to } = parse(z.object({ from: day, to: day }), req.query);
  res.json({ data: await listPicks(from, to) });
});

router.put('/picks', can('picks.edit'), async (req, res) => {
  const input = parse(pickKey.extend({ foodId: idParams.shape.id, note: z.string().trim().max(200).nullish(), videoUrl: youtubeUrl.nullish(), buyUrl: buyUrl.nullish() }), req.body);
  await setPick(input);
  await log(req, 'pick.set', `${input.kind} ${input.date}`, { foodId: input.foodId });
  res.json({ data: { saved: true } });
});

router.delete('/picks', can('picks.edit'), async (req, res) => {
  const { kind, date } = parse(pickKey, req.query);
  await deletePick(kind, date);
  await log(req, 'pick.remove', `${kind} ${date}`);
  res.json({ data: { deleted: true } });
});

// ── feature switches ──

router.get('/features', async (_req, res) => {
  res.json({ data: await readFeatures() });
});

router.put('/features/:key', can('features.edit'), async (req, res) => {
  const { key } = parse(z.object({ key: z.enum(FEATURE_KEYS) }), req.params);
  const { enabled } = parse(z.object({ enabled: z.boolean() }), req.body);
  const features = await setFeature(key, enabled);
  await log(req, 'feature.set', key, { enabled });
  res.json({ data: features });
});

// ── system properties ──
// Server settings kept in the database (lib/properties.ts). Seen and changed by settings.edit
// only: they decide which AI is used and how much of it.

router.get('/properties', can('settings.edit'), async (_req, res) => {
  res.json({ data: await describeProperties() });
});

router.put('/properties', can('settings.edit'), async (req, res) => {
  const input = parse(
    z.object({
      key: z.enum(PROPERTY_KEYS as [string, ...string[]]).transform(k => k as (typeof PROPERTY_KEYS)[number]),
      environment: z.string().trim().toLowerCase().regex(ENVIRONMENT_NAME, 'Use a short name like all, development, staging or production'),
      value: z.string().max(1000),
      active: z.boolean(),
      note: z.string().trim().max(300).nullish(),
    }),
    req.body,
  );
  await setProperty(input, panelUser(req).email);
  await log(req, 'property.set', input.key, { environment: input.environment, value: input.value, active: input.active });
  res.json({ data: await describeProperties() });
});

router.delete('/properties/:id', can('settings.edit'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  await deleteProperty(id);
  await log(req, 'property.delete', id);
  res.json({ data: await describeProperties() });
});

// ── the panel's own team ──

const role = z.enum(PANEL_ROLES);

router.get('/team', can('team.manage'), async (_req, res) => {
  res.json({ data: await listTeam() });
});

router.post('/team', can('team.manage'), async (req, res) => {
  const input = parse(z.object({ email: z.string().trim().toLowerCase().email().max(200), name: z.string().trim().max(100).nullish(), role }), req.body);
  const member = await addTeamMember(input);
  await log(req, 'team.add', member.email, { role: member.role });
  res.status(201).json({ data: member });
});

router.patch('/team/:id', can('team.manage'), async (req, res) => {
  const { id } = parse(idParams, req.params);
  const change = parse(z.object({ role: role.optional(), isActive: z.boolean().optional() }), req.body);
  const member = await updateTeamMember(id, change);
  await log(req, 'team.update', member.email, change);
  res.json({ data: member });
});

// The organisation word the sign-in page asks for.
router.get('/settings/org', can('team.manage'), async (_req, res) => {
  res.json({ data: { org: await getOrgCode() } });
});

router.put('/settings/org', can('team.manage'), async (req, res) => {
  const { org: value } = parse(z.object({ org: org.pipe(z.string().min(3, 'Use at least 3 characters')) }), req.body);
  await setOrgCode(value);
  // The word itself is not written to the log, where more people can read it.
  await log(req, 'settings.org_changed');
  res.json({ data: { org: value } });
});

// ── what was done in the panel ──

router.get('/audit', can('audit.view'), async (req, res) => {
  const { limit, offset } = parse(z.object(paging), req.query);
  res.json({ data: await listAudit(limit, offset) });
});

export default router;
