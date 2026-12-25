import { Request, Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { otpSendLimiter } from '../../auth/middleware/rateLimit';
import type { RequestMeta } from '../../auth/services/authEvents';
import { OTP_LENGTH } from '../../auth/services/otpService';
import { MESSAGE_MAX } from '../../lib/chat';
import { AppError } from '../../lib/errors';
import { parse } from '../../lib/validation';
import { day, goalSchema, id, idParams } from '../schemas';
import {
  activateClientPlan,
  assertClient,
  assertDietitian,
  clientDay,
  clientOverview,
  clientPlan,
  clientPlans,
  clientProgress,
  createClientPlan,
  createLibraryPlan,
  deactivateClientPlan,
  deleteClientPlan,
  deleteLibraryPlan,
  dietitianMe,
  inviteClient,
  leaveDietitian,
  libraryPlan,
  listClients,
  listLibrary,
  MAX_CLIENTS_A_SEND,
  onboardClient,
  removeClient,
  saveNotes,
  sendLibraryPlan,
  setClientGoal,
  updateClientPlan,
  updateLibraryPlan,
  verifyClient,
} from '../services/dietitianService';
import { createSchema as planSchema, updateSchema as planUpdateSchema } from './mealPlanRoutes';
import { onboardingSchema } from './profileRoutes';

// Dietitian mode. /me and /mine are for any user (who are my dietitians; leave one).
// Everything under /clients is for a dietitian, and every /clients/:id route for a dietitian
// whose client that user is: anyone else gets "not found", never someone's data.

const email = z.string().trim().toLowerCase().pipe(z.email('Invalid email address'));
const code = z.string().trim().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), `Code must be ${OTP_LENGTH} digits`);

const notesSchema = z.object({
  notes: z
    .string()
    .trim()
    .max(5000)
    // Empty, null or left out: no notes.
    .nullish()
    .transform(v => v || null),
});

// The dietitian answers the same questions the client would, except the username.
// She cannot agree to the terms for them either.
const clientOnboardingSchema = onboardingSchema.omit({ username: true, acceptedTerms: true });

const planParams = z.object({ id, planId: id });
const libraryParams = z.object({ planId: id });

// What goes with a plan being sent: whether the client follows it from today, and her words for the chat.
const sendFields = {
  activate: z.boolean().optional(),
  message: z
    .string()
    .trim()
    .max(MESSAGE_MAX)
    .nullish()
    .transform(v => v || null),
};

const metaOf = (req: Request): RequestMeta => ({ ip: req.ip ?? null, userAgent: req.get('user-agent')?.slice(0, 300) ?? null });

/** The dietitian asking, the client asked about, and what is known of the client: 403 / 404 otherwise. */
async function clientOf(req: Request) {
  const dietitianId = authContext(req).user.id;
  const { id: clientId } = parse(idParams, req.params);
  return { dietitianId, clientId, ...(await assertClient(dietitianId, clientId)) };
}

const router = Router();
router.use(requireAuth());

// ── any user ──

router.get('/me', async (req, res) => {
  res.json({ data: await dietitianMe(authContext(req).user.id) });
});

router.delete('/mine/:dietitianId', async (req, res) => {
  const { dietitianId } = parse(z.object({ dietitianId: id }), req.params);
  res.json({ data: await leaveDietitian(authContext(req).user.id, dietitianId) });
});

// ── a dietitian's clients ──

router.get('/clients', async (req, res) => {
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.json({ data: await listClients(dietitianId) });
});

// A code goes to the person's email; they read it out to the dietitian. Limited like every other code.
// The client always picks their own username: one sent here is ignored.
router.post('/clients/invite', otpSendLimiter, async (req, res) => {
  const input = parse(z.object({ email }), req.body);
  res.json({ data: await inviteClient(authContext(req).user.id, input, metaOf(req)) });
});

router.post('/clients/verify', async (req, res) => {
  const input = parse(z.object({ email, code }), req.body);
  res.status(201).json({ data: await verifyClient(authContext(req).user.id, input, metaOf(req)) });
});

// ── her plan library: plans kept to send to clients ──

router.get('/plans', async (req, res) => {
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.json({ data: await listLibrary(dietitianId) });
});

router.post('/plans', async (req, res) => {
  const input = parse(planSchema, req.body);
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.status(201).json({ data: await createLibraryPlan(dietitianId, input) });
});

router.get('/plans/:planId', async (req, res) => {
  const { planId } = parse(libraryParams, req.params);
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.json({ data: await libraryPlan(dietitianId, planId) });
});

router.patch('/plans/:planId', async (req, res) => {
  const { planId } = parse(libraryParams, req.params);
  const update = parse(planUpdateSchema, req.body);
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.json({ data: await updateLibraryPlan(dietitianId, planId, update) });
});

router.delete('/plans/:planId', async (req, res) => {
  const { planId } = parse(libraryParams, req.params);
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.json({ data: await deleteLibraryPlan(dietitianId, planId) });
});

// Sends the plan as it is to the chosen clients: each gets a copy of their own.
router.post('/plans/:planId/send', async (req, res) => {
  const { planId } = parse(libraryParams, req.params);
  const input = parse(z.object({ clientIds: z.array(id).min(1).max(MAX_CLIENTS_A_SEND), ...sendFields }), req.body);
  const dietitianId = authContext(req).user.id;
  await assertDietitian(dietitianId);
  res.status(201).json({ data: await sendLibraryPlan(dietitianId, planId, input) });
});

router.get('/clients/:id', async (req, res) => {
  const { dietitianId, clientId, today } = await clientOf(req);
  res.json({ data: await clientOverview(dietitianId, clientId, today) });
});

router.delete('/clients/:id', async (req, res) => {
  const { dietitianId, clientId } = await clientOf(req);
  res.json({ data: await removeClient(dietitianId, clientId) });
});

router.put('/clients/:id/notes', async (req, res) => {
  const { notes } = parse(notesSchema, req.body);
  const { dietitianId, clientId } = await clientOf(req);
  res.json({ data: await saveNotes(dietitianId, clientId, notes) });
});

// Either the client answers the first-run questions or the dietitian does, never both.
router.post('/clients/:id/onboarding', async (req, res) => {
  const input = parse(clientOnboardingSchema, req.body);
  const { dietitianId, clientId, onboarded } = await clientOf(req);
  if (onboarded) throw new AppError(409, 'ALREADY_ONBOARDED', 'This client has already answered these questions');
  res.json({ data: await onboardClient(dietitianId, clientId, input) });
});

// Any day back to the client's first, read as it is now. No date: the client's today.
router.get('/clients/:id/day', async (req, res) => {
  const { date } = parse(z.object({ date: day.optional() }), req.query);
  const { clientId, today } = await clientOf(req);
  res.json({ data: await clientDay(clientId, date ?? today) });
});

router.get('/clients/:id/progress', async (req, res) => {
  const range = parse(z.object({ from: day.optional(), to: day.optional() }), req.query);
  const { clientId } = await clientOf(req);
  res.json({ data: await clientProgress(clientId, range) });
});

router.put('/clients/:id/goal', async (req, res) => {
  const input = parse(goalSchema, req.body);
  const { dietitianId, clientId } = await clientOf(req);
  res.json({ data: await setClientGoal(dietitianId, clientId, input) });
});

// ── a client's meal plans ──

router.get('/clients/:id/plans', async (req, res) => {
  const { clientId } = await clientOf(req);
  res.json({ data: await clientPlans(clientId) });
});

router.post('/clients/:id/plans', async (req, res) => {
  // `sourcePlanId`: the plan of her library this one started from. `saveToLibrary`: keep a copy there too.
  const input = parse(planSchema.extend({ ...sendFields, sourcePlanId: id.nullish(), saveToLibrary: z.boolean().optional() }), req.body);
  const { dietitianId, clientId } = await clientOf(req);
  res.status(201).json({ data: await createClientPlan(dietitianId, clientId, input) });
});

// Declared before the routes with a plan's id, so "deactivate" is never read as one.
router.post('/clients/:id/plans/deactivate', async (req, res) => {
  const { clientId } = await clientOf(req);
  res.json({ data: await deactivateClientPlan(clientId) });
});

router.post('/clients/:id/plans/:planId/activate', async (req, res) => {
  const { planId } = parse(planParams, req.params);
  const { clientId } = await clientOf(req);
  res.json({ data: await activateClientPlan(clientId, planId) });
});

router.get('/clients/:id/plans/:planId', async (req, res) => {
  const { planId } = parse(planParams, req.params);
  const { clientId } = await clientOf(req);
  res.json({ data: await clientPlan(clientId, planId) });
});

router.patch('/clients/:id/plans/:planId', async (req, res) => {
  const { planId } = parse(planParams, req.params);
  const update = parse(planUpdateSchema, req.body);
  const { clientId } = await clientOf(req);
  res.json({ data: await updateClientPlan(clientId, planId, update) });
});

router.delete('/clients/:id/plans/:planId', async (req, res) => {
  const { planId } = parse(planParams, req.params);
  const { clientId } = await clientOf(req);
  res.json({ data: await deleteClientPlan(clientId, planId) });
});

export default router;
