import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db/client';
import { systemProperties } from '../db/schema';
import { cached, forget } from './cache';
import { appEnv, isTest } from './env';
import { AppError } from './errors';
import { logger } from './logger';

// Server settings that can be changed without a new deploy: from the control panel, kept in
// the system_properties table (seeded by drizzle/0044_system_properties_seed.sql). They used
// to be in .env; .env now keeps only what a server needs before it can reach the database,
// and keys and passwords.
//
// Which value counts, on a deploy whose APP_ENV is E:
//   1. the active row for E
//   2. the active row for 'all'
//   3. the default written below
// A row whose value does not read as a valid setting is skipped, with a warning in the log.
//
// Only what is listed here can be set. Keys and passwords stay in .env, never in the database.
// To add one: an entry below, a row in a seed migration, and read it with `await properties()`.

/** An empty value leaves the setting unset. */
const optional = <T extends z.ZodType>(schema: T) =>
  z
    .literal('')
    .transform(() => undefined)
    .or(schema);
const text = z.string().trim().min(1);
const flag = z.enum(['true', 'false']).transform(v => v === 'true');
const int = (min: number, max = Number.MAX_SAFE_INTEGER) => z.coerce.number().int().min(min).max(max);
const positive = (max = Number.MAX_SAFE_INTEGER) => z.coerce.number().positive().max(max);

interface Definition<T> {
  group: string;
  /** What it does, shown in the panel. */
  hint: string;
  /** Reads the text kept in the database. */
  schema: z.ZodType<T>;
  /** Used when no row applies. */
  fallback: () => T;
}

const define = <T>(group: string, hint: string, schema: z.ZodType<T>, fallback: T): Definition<T> => ({ group, hint, schema, fallback: () => fallback });

export const PROPERTIES = {
  // ── AI ──
  AI_TIMEOUT_MS: define('AI', 'How long one model gets to answer before the next is tried, in milliseconds.', int(1000, 120_000), 20_000),
  AI_DAILY_QUOTA: define('AI', 'AI requests one user may make in 24 hours.', int(1), 30),
  AI_AUTOSCAN_DAILY_QUOTA: define('AI', 'Gallery photos auto-scan may send per user in 24 hours, apart from the daily quota.', int(0), 8),
  AI_REUSE_TEXT_DAYS: define(
    'AI',
    'Days the answer to a typed meal is reused when the same user types the same words. 0: never. Set back to 0 while changing the prompts.',
    int(0, 90),
    0,
  ),
  SARVAM_MODEL: define('Sarvam', 'Model for typed and spoken meals and for meal suggestions.', text, 'sarvam-105b-conversations'),

  // ── sign-in ──
  ACCESS_TOKEN_TTL_MIN: define('Sign-in', 'Minutes an access token lasts. The app renews it by itself.', int(1, 24 * 60), 90),
  SESSION_IDLE_DAYS: define('Sign-in', 'A session not used for this many days ends. 0: it lasts until the user signs out.', int(0, 3650), 0),
  OTP_TTL_MIN: define('Sign-in', 'Minutes a sign-in code stays valid.', int(1, 60), 10),
  OTP_MAX_ATTEMPTS: define('Sign-in', 'Wrong tries allowed on one code.', int(1, 20), 5),
  OTP_RESEND_COOLDOWN_SEC: define('Sign-in', 'Seconds before another code can be asked for.', int(0, 600), 30),
  OTP_MAX_PER_HOUR: define('Sign-in', 'Codes one email or phone number may be sent in an hour.', int(1, 100), 6),
  SMS_OTP_TEMPLATE: define<string | undefined>(
    'Sign-in',
    'Wording of the code text message, with {code} and {minutes} (and {hash} to place the Android signature). Empty: the built-in wording.',
    optional(text.max(300).refine(t => t.includes('{code}'), 'Must contain {code}')),
    undefined,
  ),
  ACCOUNT_STATE_CACHE_TTL_SEC: define('Sign-in', 'Seconds an account’s suspended state and a session’s sign-out are remembered on each server.', int(0, 600), 30),
  PANEL_SESSION_HOURS: define('Sign-in', 'Hours a control panel sign-in lasts.', positive(24 * 30), 8),

  // ── rate limits (the windows stay in .env: they are set when the server starts) ──
  AUTH_RATE_LIMIT_MAX: define('Rate limits', 'Sign-in attempts per network address in the window.', int(1), 30),
  SESSION_RATE_LIMIT_MAX: define('Rate limits', 'Token renewals per network address in the window. Keep it high: phones share addresses.', int(1), 600),
  OTP_SEND_RATE_LIMIT_MAX: define('Rate limits', 'Code requests per email or phone number in the window.', int(1), 5),
  MAP_RATE_LIMIT_MAX: define('Rate limits', 'Map pictures one user may ask for in an hour.', int(1), 240),
  VOICE_RATE_LIMIT_MAX: define('Rate limits', 'Recordings and spoken answers one user may ask for in an hour, together.', int(1), 60),
  REFERRAL_RATE_LIMIT_MAX: define('Rate limits', 'Referral codes one user may look up or use in ten minutes.', int(1), 20),

  // ── maps ──
  MAP_GOOGLE_ENABLED: define(
    'Maps',
    'true or false. The live Google map on the run, walk and ride screen: pan, zoom, back to your location, street names. Needs an app built with a Google Maps key.',
    flag,
    true,
  ),
  MAP_MAPBOX_ENABLED: define(
    'Maps',
    'true or false. Mapbox map pictures: under the route while tracking when Google is off, and on the shared picture of a run. Each is a paid Mapbox request. Needs MAPBOX_TOKEN.',
    flag,
    true,
  ),
};

export type PropertyKey = keyof typeof PROPERTIES;
export const PROPERTY_KEYS = Object.keys(PROPERTIES) as PropertyKey[];
export type Properties = {
  [K in PropertyKey]: ReturnType<(typeof PROPERTIES)[K]['fallback']>;
};

// A setting left in .env after it moved here would otherwise be ignored without a word.
const leftInEnv = PROPERTY_KEYS.filter(key => (process.env[key] ?? '').trim() !== '');
if (leftInEnv.length && !isTest) {
  logger.warn({ keys: leftInEnv }, 'These are system properties now (control panel → System properties); their values in .env are ignored');
}

type Row = Pick<typeof systemProperties.$inferSelect, 'key' | 'environment' | 'value' | 'active'>;

/** The settings in force, from the rows that apply to this deploy. */
export function resolveProperties(rows: Row[], environment = appEnv): Properties {
  const values: Record<string, unknown> = {};
  for (const key of PROPERTY_KEYS) {
    const definition: Definition<unknown> = PROPERTIES[key];
    const candidates = [environment, 'all'].map(e => rows.find(r => r.key === key && r.environment === e && r.active));
    values[key] = definition.fallback();
    for (const row of candidates) {
      if (!row) continue;
      const parsed = definition.schema.safeParse(row.value);
      if (parsed.success) {
        values[key] = parsed.data;
        break;
      }
      logger.warn({ key, environment: row.environment, value: row.value }, 'Ignoring a system property that is not a valid setting');
    }
  }
  return values as Properties;
}

const CACHE_KEY = 'system-properties';
/** A change in the panel reaches this instance at once, and the others within this. */
const CACHE_MS = 30_000;

const DEFAULTS = resolveProperties([]);
/** What the last read found. */
let latest: Properties | null = null;

/** The settings in force now. Kept in memory for a short while; the defaults if the database cannot be read. */
export function properties(): Promise<Properties> {
  if (isTest) return Promise.resolve(DEFAULTS);
  return cached(CACHE_KEY, CACHE_MS, async () => {
    try {
      const rows = await db
        .select()
        .from(systemProperties)
        .where(and(eq(systemProperties.active, true), inArray(systemProperties.environment, ['all', appEnv])));
      return (latest = resolveProperties(rows));
    } catch (err) {
      logger.error({ err }, 'Could not read system properties; using the defaults');
      return DEFAULTS;
    }
  });
}

/**
 * For code that cannot wait on the database (it runs on every request, or is not async): the
 * settings the last read found, the defaults before the first. A read is started when they are old.
 */
export function propertiesNow(): Properties {
  properties().catch(() => {});
  return latest ?? DEFAULTS;
}

/** How a value is written in the database and shown in the panel. */
export function formatProperty(value: unknown): string {
  if (value === undefined || value === null) return '';
  return Array.isArray(value) ? value.join(',') : String(value);
}

// ── for the control panel ──

export async function describeProperties() {
  const rows = await db.select().from(systemProperties).orderBy(systemProperties.key, systemProperties.environment);
  const now = resolveProperties(rows.filter(r => r.environment === 'all' || r.environment === appEnv));
  return {
    environment: appEnv,
    properties: PROPERTY_KEYS.map(key => ({
      key,
      group: PROPERTIES[key].group,
      hint: PROPERTIES[key].hint,
      defaultValue: formatProperty(PROPERTIES[key].fallback()),
      value: formatProperty(now[key]),
      rows: rows.filter(r => r.key === key),
    })),
    /** Rows for keys the server no longer knows, so they can be cleaned up. */
    unknown: rows.filter(r => !(PROPERTY_KEYS as string[]).includes(r.key)),
  };
}

export const ENVIRONMENT_NAME = /^[a-z][a-z0-9_-]{0,31}$/;

/** Adds or changes the row for a key in one environment. Throws when the value is not a valid setting. */
export async function setProperty(
  input: {
    key: PropertyKey;
    environment: string;
    value: string;
    active: boolean;
    note?: string | null;
  },
  actor: string,
) {
  const definition: Definition<unknown> = PROPERTIES[input.key];
  const parsed = definition.schema.safeParse(input.value.trim());
  if (!parsed.success) throw new AppError(400, 'INVALID_PROPERTY', `${input.key}: ${parsed.error.issues[0]?.message ?? 'not a valid value'}`);
  // Kept as it will be read back, so the panel shows the tidy form.
  const value = formatProperty(parsed.data);
  const row = {
    value,
    active: input.active,
    note: input.note?.trim() || null,
    updatedBy: actor,
  };
  await db
    .insert(systemProperties)
    .values({ key: input.key, environment: input.environment, ...row })
    .onConflictDoUpdate({
      target: [systemProperties.key, systemProperties.environment],
      set: { ...row, updatedAt: new Date() },
    });
  forget(CACHE_KEY);
}

export async function deleteProperty(id: string): Promise<boolean> {
  const deleted = await db.delete(systemProperties).where(eq(systemProperties.id, id)).returning({ id: systemProperties.id });
  forget(CACHE_KEY);
  return deleted.length > 0;
}
