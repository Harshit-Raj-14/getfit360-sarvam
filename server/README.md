# GetFit 360 — Server

Node + Express + TypeScript API. Postgres through Drizzle ORM. Supabase is the database and
the file storage; sign-in (codes, Google, sessions) is our own, in `src/auth`.

## Setup

```bash
npm install
cp .env.example .env     # then fill in the values (see below)
npm run db:migrate       # create / update tables
npm run db:seed          # add the starter food list
npm run dev              # http://localhost:8080
```

| Script | What it does |
|--------|--------------|
| `npm run dev` | Run with reload |
| `npm run build` / `npm start` | Compile to `dist/` and run |
| `npm run typecheck` | Type-check only |
| `npm run try` | The website's "Try it" page on http://localhost:8090/try. Needs only `SARVAM_API_KEY`, and never touches the database |
| `npm test` | Unit tests (no database or network needed) |
| `npm run test:e2e` | End-to-end suite against the database in `.env`, with a fake AI provider in place of Sarvam. Creates two throwaway users and deletes them |
| `npm run db:generate` | After editing `src/db/schema.ts`: generate a migration into `drizzle/` |
| `npm run db:migrate` | Apply pending migrations |
| `npm run db:seed` | Add system foods that are missing |
| `npm run db:seed:ideas` | Add the "What to eat?" dishes (`src/db/seed/healthyIdeas.ts`) and copy a photo for each from Wikimedia Commons into the public `food-images` storage bucket |
| `npm run db:seed:products -- 1000` | Add that many packaged products sold in India (with barcodes) from Open Food Facts, most scanned first. Skips what is already there. `-- 0` adds nothing and refreshes the stored products (rating values, shelf, processing level, photo) |
| `npm run db:studio` | Browse the database |

## Environment

| Group | Variables | Needed for |
|-------|-----------|------------|
| Supabase | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Always (file storage) |
| Database | `DATABASE_URL` | Always. Use the pooler string when deploying |
| Sign-in | `AUTH_JWT_SECRET`, `AUTH_METHODS` (`google`, `email`, `phone`) | Always. The secret signs access tokens; the list says which sign-in methods are accepted |
| Deploy name | `APP_ENV` | Which system properties rows apply here (`development`, `staging`, `production`, ...). Empty = `NODE_ENV` |
| Google | `GOOGLE_CLIENT_IDS` | Google sign-in: the OAuth client IDs whose tokens are accepted |
| Text messages | `SMS_PROVIDER` (`twilio`), `TWILIO_*` | Phone codes |
| AI | `SARVAM_API_KEY` | Sarvam AI, the only AI used: meals from text, voice and photos, meal suggestions and the spoken coach |
| Email | `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` | Email codes, daily report email |
| Jobs | `JOBS_IN_PROCESS`, `JOB_SECRET` | Daily report scheduling |

### System properties

Settings tuned while the server runs are not in `.env` but in the `system_properties` table,
changed in the control panel (System properties, needs the `settings.edit` permission): the
Sarvam model, the AI timeout and daily limits,
sign-in timings (token and code lifetimes, idle sessions), code rules, the rate limit counts,
and the map switches. `src/lib/properties.ts` lists them all with their defaults.

A row is for one environment (`APP_ENV`) or for `all`. A server uses its own environment's
active row, else the active `all` row, else the default; a change reaches every server within
30 seconds. Migrations `0044` and `0045` seed the rows. A setting still left in `.env` is
ignored, and the server says so in its log when it starts.

Without AI keys the AI endpoints answer `503 AI_NOT_CONFIGURED`; without SMTP the daily
report is still available in-app and by push, just not by email.

## Sign-in

Nothing is set up in the Supabase dashboard: Supabase Auth is not used.

- **Tables** — `users` (who can sign in), `otp_codes` (keyed hashes of one-time codes),
  `sessions` (one per signed-in app: hashed refresh token, device, IPs, last use, why it ended)
  and `auth_events` (append-only history of sign-ups, sign-ins, codes sent, wrong codes, sign-outs).
- **Codes** — 6 digits, valid `OTP_TTL_MIN` minutes, `OTP_MAX_ATTEMPTS` guesses, one use, only
  the newest works. New and returning users take the same step; the account is created when
  the code is verified. A method is offered by `GET /auth/methods` only when it can work:
  email needs `SMTP_*`, phone needs `SMS_PROVIDER`. Outside production a code with no sender
  is written to the server log instead. Asking again is allowed after
  `OTP_RESEND_COOLDOWN_SEC` and at most `OTP_MAX_PER_HOUR` times an hour; the answer to a
  send says how long to wait (`resendAfterSec`), and a refusal says how long is left.
- **Message wording** — the code email and text message live in
  `src/auth/templates/otpMessages.ts`. `SMS_OTP_TEMPLATE` replaces the text message's wording
  (for SMS companies that only send registered templates).
- **Adding an email or phone** — a signed-in user adds or changes one with
  `POST /auth/identity/otp/send` then `/auth/identity/otp/verify`. Those codes are tied to
  that user and cannot be used to sign in. An address that belongs to another account is refused.
  The owner is then told at the email (or, failing that, phone) the account had before the
  change; wording in `src/auth/templates/securityMessages.ts`.
- **Apple** — iPhone only. The app sends Apple's identity token to `POST /auth/apple`; the API
  checks Apple's signature and that the token was issued for one of `APPLE_CLIENT_IDS` (the
  app's bundle identifier). Offered only when `apple` is in `AUTH_METHODS` and that row is set.
- **Devices** — `GET /auth/sessions` lists where the account is signed in,
  `DELETE /auth/sessions/:id` signs one device out, `POST /auth/sessions/revoke-others` all
  but the one asking.
- **Delete account** — the app's "Delete account" calls `POST /auth/account/suspend`: the
  account is closed and every device signed out, nothing is erased, and signing in again
  offers `POST /auth/account/reactivate`.
- **Google** — the app sends Google's ID token; the API checks Google's signature and that the
  token was issued for one of `GOOGLE_CLIENT_IDS`. No code is sent. A Google account whose
  email already has an account here signs into that account.
- **Sessions** — a 15-minute access token (JWT signed with `AUTH_JWT_SECRET`) plus a refresh
  token that changes on every use. The refresh token before the current one is still accepted,
  so a reply lost on a bad connection does not sign the user out. A session ends on sign-out,
  on suspension, or after `SESSION_IDLE_DAYS` unused (0 = never). Every request checks that
  its session is still open, so an ended session is refused (`401 SESSION_ENDED`) at once on
  the server that ended it, and within `ACCOUNT_STATE_CACHE_TTL_SEC` on any other instance.
- **A new SMS company** — add a provider in `src/lib/sms.ts` and its name to `SMS_PROVIDER` in
  `src/lib/env.ts`.

The `meal-photos` storage bucket is created automatically on first upload.

## API (`/api/v1`, Bearer token unless noted)

| Area | Routes |
|------|--------|
| Auth | `GET /auth/methods` (public), `POST /auth/google` (public), `POST /auth/otp/send`, `POST /auth/otp/verify`, `POST /auth/refresh` (public), `POST /auth/logout`, `GET /auth/me`, `POST /auth/account/suspend`, `POST /auth/account/reactivate` |
| Profile | `GET /profile`, `PATCH /profile`, `POST /profile/onboarding` |
| Goals | `GET /goals/current`, `GET /goals`, `POST /goals`, `POST /goals/calculate`, `GET /goals/progress` |
| Weight | `POST /weight`, `GET /weight` |
| Foods | `GET /foods`, `POST /foods`, `GET /foods/recent`, `GET /foods/favorites`, `GET /foods/ratings`, `GET /foods/categories`, `GET /foods/barcode/:code`, `GET/PATCH/DELETE /foods/:id`, `GET /foods/:id/rating`, `PUT/DELETE /foods/:id/favorite`. Every food carries a health `rating` |
| Meals | `POST /meals`, `GET /meals`, `GET /meals/recent`, `GET /meals/favorites`, `GET/PATCH/DELETE /meals/:id`, `PUT/DELETE /meals/:id/favorite`, `POST /meals/:id/relog` |
| Meal plans | `GET /meal-plans`, `POST /meal-plans`, `GET/PATCH/DELETE /meal-plans/:id`, `POST /meal-plans/:id/log`, `POST /meal-plans/:id/activate`, `POST /meal-plans/active/deactivate`, `GET /meal-plans/active/today`, `POST /meal-plans/items/log` |
| Water | `GET /water`, `POST /water`, `DELETE /water/:id` |
| Exercise | `GET /exercise`, `POST /exercise` (takes an optional `title`, the user's own name for the activity, up to 60 characters), `PATCH /exercise/:id` (changes that name; an empty one removes it), `PUT /exercise/steps` (the day's steps as counted by the phone: one entry a day, replaced each time), `DELETE /exercise/:id`. Calories burned are added back to the day's remaining calories |
| Runs | `GET /runs`, `GET /runs/:id`, `POST /runs`, `DELETE /runs/:id`, `GET /runs/map` and `GET /runs/map/status` (the street map for a run's picture, fetched from Mapbox by the server so the token stays here). A run tracked with the phone's location: its route, distance, time and calories. Saving one logs a running activity for the day; the app makes the id, so the same run sent twice is stored once (and that is how it is renamed) |
| Settings | `GET /settings`, `PATCH /settings`, `PUT/DELETE /settings/push-token` |
| Uploads | `POST /uploads/meal-photo`, `GET /uploads/meal-photo-url` |
| AI | `GET /ai/status`, `POST /ai/analyze`, `GET /ai/analyses/:id`, `POST /ai/recommendations/meals`, `POST /ai/speech/transcribe` (Saaras), `POST /ai/speech/coach` (Sarvam 105B, then Bulbul) |
| Dashboard | `GET /dashboard/today`, `GET /dashboard/day`, `GET /dashboard/trends` |
| Reports | `GET /reports/daily`, `GET /reports/daily/file?format=image\|pdf` (drawn on demand, never stored), `POST /reports/daily/send`, `POST /reports/jobs/daily` (scheduler, `x-job-secret`) |
| Health | `GET /health`, `GET /health/ready` (public, not under `/api/v1`) |

Responses are `{ data }`; errors are `{ error: { code, message, details, requestId } }`.

## Structure

```
index.ts                 app assembly; one app.use() line per feature router
src/auth/                middleware / routes / services
src/v1/routes|services   one routes file and one service file per feature
src/ai/                  provider contract, registry, router, prompts, Sarvam 105B and Sarvam Vision
src/try/                 the "Try it" page's API: no account, no database, nothing saved
src/speech/              Saaras (speech to text) and Bulbul (text to speech)
src/db/                  Drizzle schema, database handle, seed data
src/lib/                 env, logger, errors, validation, mail, push, storage, shared rules
drizzle/                 SQL migrations (generated + hand-written)
tests/                   unit tests; tests/e2e is the end-to-end suite
```

Rules that keep it loosely coupled:

- Every outside service sits behind an interface (`AiProvider`, `StorageProvider`, `sendMail`,
  `sendPush`); vendor SDKs are imported only in their adapter file.
- Database access goes through Drizzle, which bypasses row-level security: **every query on
  user data filters by the user's id.** RLS is on with no policies only to lock Supabase's
  own data API out.
- Tunable numbers live in one place each: `lib/env.ts`, `lib/nutrition.ts`, `lib/goalRules.ts`, `lib/rating.ts`.
- Packaged products come from Open Food Facts through `lib/productLookup.ts`, the only file that knows about it.

## Adding things

- **A feature:** `src/v1/routes/<name>Routes.ts` + `src/v1/services/<name>Service.ts` + one
  line in `index.ts`.
- **An AI provider:** `src/ai/providers/<name>Provider.ts` implementing `AiProvider`, its key
  in `lib/env.ts`, one entry in `src/ai/registry.ts`.
- **A table:** edit `src/db/schema.ts`, `npm run db:generate`, add `enable row level security`
  for the new table to the generated SQL, `npm run db:migrate`.

## Deploying

`Dockerfile` builds a production image. On an always-on host leave `JOBS_IN_PROCESS=true`.
On a serverless host set it to `false` and have a scheduler `POST /api/v1/reports/jobs/daily`
every few minutes with the header `x-job-secret: <JOB_SECRET>`. Rate limits and the
account-state cache are per instance; move them to a shared store before running several
instances.
