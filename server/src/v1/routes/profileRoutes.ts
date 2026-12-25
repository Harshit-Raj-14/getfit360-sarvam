import { Router } from 'express';
import { z } from 'zod';
import { authContext, requireAuth } from '../../auth/middleware/authMiddleware';
import { parse } from '../../lib/validation';
import { goalSchema, healthFields, profileFields, username, weightKg } from '../schemas';
import { checkUsername, completeOnboarding, getProfile, updateProfile } from '../services/profileService';

// Free-form answers to onboarding questions (habits, motivation, ...), kept small.
const answers = z
  .record(z.string().max(60), z.union([z.string().max(500), z.number(), z.boolean(), z.array(z.string().max(100)).max(30)]))
  .refine(v => Object.keys(v).length <= 50, 'Too many answers');

// First and last name are optional and can be emptied again: an empty box is saved as no name.
const optionalName = z
  .string()
  .trim()
  .max(100)
  .nullable()
  .transform(v => v || null);

const updateSchema = z
  .object({ ...profileFields, ...healthFields, fullName: optionalName, firstName: optionalName, lastName: optionalName, username, avatarPath: z.string().max(500).nullable(), onboardingAnswers: answers })
  .partial();

// Also what a dietitian sends when answering for a client (dietitianRoutes.ts).
export const onboardingSchema = z.object({
  ...profileFields,
  // The app asks for a username at onboarding and leaves the name for the profile screen.
  fullName: profileFields.fullName.optional(),
  username: username.optional(),
  weightKg,
  goal: goalSchema,
  answers: answers.optional(),
  waterGoalMl: z.number().int().min(250).max(10000).optional(),
  // Older app versions do not ask.
  allergies: healthFields.allergies.optional(),
  healthConditions: healthFields.healthConditions.optional(),
  // Ticked in the app before the account is made: no account without agreeing to the terms and the privacy policy.
  acceptedTerms: z.literal(true, 'Please agree to the Terms and Conditions and the Privacy Policy'),
});

const router = Router();
router.use(requireAuth());

router.get('/', async (req, res) => {
  res.json({ data: await getProfile(authContext(req).user.id) });
});

// Asked as the user types: is this name free, and if not, what is close to it that is.
// Any text is accepted here, so a name that breaks the rules gets its reason, not an error.
router.get('/username/check', async (req, res) => {
  const { username: typed } = parse(z.object({ username: z.string().max(60) }), req.query);
  res.json({ data: await checkUsername(authContext(req).user.id, typed) });
});

router.patch('/', async (req, res) => {
  const update = parse(updateSchema, req.body);
  res.json({ data: await updateProfile(authContext(req).user.id, update) });
});

router.post('/onboarding', async (req, res) => {
  const input = parse(onboardingSchema, req.body);
  res.json({ data: await completeOnboarding(authContext(req).user.id, input) });
});

export default router;
