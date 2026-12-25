import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config({ quiet: true });

const optionalString = z
  .string()
  .optional()
  .transform(v => (v && v.trim() !== '' ? v.trim() : undefined));

const flag = (fallback: boolean) =>
  z
    .enum(['true', 'false'])
    .default(fallback ? 'true' : 'false')
    .transform(v => v === 'true');

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  // Which deploy this is (development, staging, production, ...): picks the system_properties
  // rows that apply here. Empty = NODE_ENV.
  APP_ENV: optionalString.transform(v => v?.toLowerCase()),
  PORT: z.coerce.number().int().positive().default(8080),
  LOG_LEVEL: z.string().default('info'),
  // pretty = coloured lines for people, json = one object per line for a log service.
  // Left empty: pretty while developing, json in production.
  LOG_FORMAT: z.enum(['pretty', 'json']).optional().or(z.literal('').transform(() => undefined)),
  // Print what each request sent and was answered. Left empty: on while developing, off in
  // production (answers hold people's health data).
  LOG_BODIES: z.enum(['true', 'false']).optional().or(z.literal('').transform(() => undefined)),
  LOG_BODY_MAX: z.coerce.number().int().positive().default(1500),

  // Supabase is the database and the file storage. Sign-in is our own (src/auth).
  SUPABASE_URL: z.url().transform(v => v.replace(/\/+$/, '')),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(1),

  DATABASE_URL: z.string().regex(/^postgres(ql)?:\/\//, 'Must be a postgres:// connection string'),
  DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),

  CORS_ORIGINS: z.string().default(''),

  // Sign-in methods the API accepts: any of google, apple, email, phone.
  AUTH_METHODS: z
    .string()
    .default('google,email,phone')
    .transform(v => v.split(',').map(m => m.trim().toLowerCase()).filter(Boolean))
    .pipe(z.array(z.enum(['google', 'apple', 'email', 'phone'])).min(1)),

  // Signs access tokens and keys the hashes of one-time codes. Changing it signs everyone out
  // of their current access token (sessions survive: the app refreshes).
  AUTH_JWT_SECRET: z.string().min(32, 'Must be at least 32 characters'),

  // Sign-in timings, code limits, rate limits, the AI providers' order and models, and other
  // settings tuned while the server runs are system properties (lib/properties.ts), changed
  // in the control panel. Only what a server needs before it reaches the database, and keys
  // and passwords, are here.

  // TODO(remove before launch): test accounts. These emails always get TEST_OTP_CODE, nothing
  // is emailed to them, and the code limits do not apply. Comma separated; empty = none.
  TEST_OTP_EMAILS: optionalString.transform(v => (v ?? '').split(',').map(e => e.trim().toLowerCase()).filter(Boolean)),
  TEST_OTP_CODE: optionalString.pipe(z.string().regex(/^\d{4}$/, 'TEST_OTP_CODE must be 4 digits').optional()),

  // Google OAuth client IDs whose ID tokens we accept (web, iOS), comma-separated.
  GOOGLE_CLIENT_IDS: z
    .string()
    .default('')
    .transform(v => v.split(',').map(x => x.trim()).filter(Boolean)),

  // Sign in with Apple: the iPhone app's bundle identifier(s) whose tokens we accept, comma-separated.
  APPLE_CLIENT_IDS: z
    .string()
    .default('')
    .transform(v => v.split(',').map(x => x.trim()).filter(Boolean)),

  // Text messages for phone codes. A provider is switched on by naming it and giving its keys.
  SMS_PROVIDER: z.enum(['twilio']).optional().or(z.literal('').transform(() => undefined)),
  TWILIO_ACCOUNT_SID: optionalString,
  TWILIO_AUTH_TOKEN: optionalString,
  // A Twilio phone number (+1...), sender name, or Messaging Service SID (MG...).
  TWILIO_FROM: optionalString,

  // Rate limit windows, set when the server starts. How many requests each allows is a system property.
  AUTH_RATE_LIMIT_WINDOW_MIN: z.coerce.number().positive().default(15),
  OTP_SEND_RATE_LIMIT_WINDOW_MIN: z.coerce.number().positive().default(15),

  // AI: switched on by giving the key. The model and the limits are system properties.
  // Sarvam AI (sarvam.ai), Indian language models.
  SARVAM_API_KEY: optionalString,

  // Email (sign-in codes, daily report)
  SMTP_HOST: optionalString,
  SMTP_PORT: z.coerce.number().int().positive().default(465),
  SMTP_USER: optionalString,
  SMTP_PASS: optionalString,
  MAIL_FROM: optionalString,
  // Control panel (/panel). Who may sign in, and the organisation word its sign-in page
  // asks for, are kept in the database (cp_users, cp_settings), not here.
  // The Google web client ID the panel signs in with. Defaults to the first of GOOGLE_CLIENT_IDS.
  PANEL_GOOGLE_CLIENT_ID: optionalString,
  // Where "please add this product" requests from the app are sent. Defaults to SMTP_USER.
  PRODUCT_REQUEST_EMAIL: optionalString,

  // Push and background jobs
  EXPO_ACCESS_TOKEN: optionalString,

  // The public address of this server, e.g. https://api.getfit360.app. Used for links in emails
  // (the "Copy code" button). Empty = emails are sent without them.
  PUBLIC_URL: optionalString.pipe(z.url().optional()).transform(v => v?.replace(/\/+$/, '')),

  // Dietitian referral links (<JOIN_BASE_URL>/join/<code>). Defaults to PUBLIC_URL; set it when
  // the links should be on another address, e.g. the website. Neither set = codes are shared
  // without a web link.
  JOIN_BASE_URL: optionalString.pipe(z.url().optional()).transform(v => v?.replace(/\/+$/, '')),
  // Store pages the /join page sends people without the app to. Empty = that button is left out.
  APP_STORE_URL: optionalString.pipe(z.url().optional()),
  PLAY_STORE_URL: optionalString.pipe(z.url().optional()),
  // For links that open the app straight away: the Apple developer team ID (iOS), and the
  // SHA-256 fingerprints of the Android signing certificates, comma separated. Empty = the
  // /.well-known file for that platform is not served.
  APPLE_TEAM_ID: optionalString,
  ANDROID_SHA256_CERTS: optionalString,


  // Mapbox access token for the street map on the picture of a run. Empty = no maps.
  MAPBOX_TOKEN: optionalString,
  JOBS_IN_PROCESS: flag(true),
  JOBS_INTERVAL_SEC: z.coerce.number().int().min(30).default(300),
  JOB_SECRET: optionalString,
});

const parsed = schema.safeParse(process.env);

if (!parsed.success) {
  const problems = parsed.error.issues.map(i => `  ${i.path.join('.')}: ${i.message}`).join('\n');
  throw new Error(`Invalid environment configuration:\n${problems}\nSee server/.env.example.`);
}

const production = parsed.data.NODE_ENV === 'production';

// On Vercel, a deploy without PUBLIC_URL still knows its production address: Vercel gives it
// as VERCEL_PROJECT_PRODUCTION_URL (a host name, no https://). Without either, emails go out
// with no "Copy code" button and referral links have no web address.
const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL?.trim();

export const env = {
  ...parsed.data,
  PUBLIC_URL: parsed.data.PUBLIC_URL ?? (vercelHost ? `https://${vercelHost.replace(/^https?:\/\//, '').replace(/\/+$/, '')}` : undefined),
  LOG_FORMAT: parsed.data.LOG_FORMAT ?? (production ? 'json' : 'pretty'),
  LOG_BODIES: parsed.data.LOG_BODIES ? parsed.data.LOG_BODIES === 'true' : !production,
};
/** The deploy's name, for system_properties rows. */
export const appEnv = env.APP_ENV ?? env.NODE_ENV;
export const isDev = env.NODE_ENV === 'development';
export const isTest = env.NODE_ENV === 'test';
export const isProd = env.NODE_ENV === 'production';
