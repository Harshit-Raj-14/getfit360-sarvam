// GetFit 360 — database schema (source of truth for tables; mirrors docs/04-schema.dbml).
//
// Conventions
// - ids are uuid, timestamps are timestamptz (UTC)
// - quantities are metric: kg, cm, g, mg, kcal
// - accounts are suspended, never deleted; everything else is hard deleted
// - grants and RLS are in hand-written migrations (drizzle/0001_*.sql, 0009_*.sql)
// - sign-in is our own: users, otp_codes, sessions and auth_events below. Supabase is the database only

import { sql } from 'drizzle-orm';
import type { HealthConditions } from '../lib/health';
import type { ReportSnapshot } from '../lib/reportSnapshot';
import {
  type AnyPgColumn,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// ───────────── Enums ─────────────

export const sexType = pgEnum('sex_type', ['male', 'female', 'other']);
export const activityLevelType = pgEnum('activity_level_type', [
  'sedentary',
  'light',
  'moderate',
  'active',
  'very_active',
]);
export const unitSystemType = pgEnum('unit_system_type', ['metric', 'imperial']);
export const dietPreferenceType = pgEnum('diet_preference_type', [
  'no_preference',
  'vegetarian',
  'vegan',
  'eggetarian',
  'non_vegetarian',
]);
export const goalKind = pgEnum('goal_kind', ['lose', 'maintain', 'gain', 'bulk']);
export const mealKind = pgEnum('meal_kind', ['breakfast', 'lunch', 'dinner', 'snack']);
export const inputMethodType = pgEnum('input_method_type', ['typed', 'voice', 'camera', 'meal_plan', 'manual']);
export const foodSourceType = pgEnum('food_source_type', ['system', 'user', 'ai']);
export const aiInputKind = pgEnum('ai_input_kind', ['text_input', 'image_input']);
export const aiStatusType = pgEnum('ai_status_type', ['pending', 'succeeded', 'failed']);
export const accountStatusType = pgEnum('account_status_type', ['active', 'suspended']);
export const suspendedByType = pgEnum('suspended_by_type', ['user', 'admin']);
export const reminderStyleType = pgEnum('reminder_style_type', ['notification', 'alarm', 'fake_call']);
export const devicePlatformType = pgEnum('device_platform_type', ['ios', 'android']);
export const reportFormatType = pgEnum('report_format_type', ['image', 'pdf']);
export const communityPostKind = pgEnum('community_post_kind', ['meal', 'report', 'run']);
export const otpChannelType = pgEnum('otp_channel_type', ['email', 'phone']);
export const otpPurposeType = pgEnum('otp_purpose_type', ['login', 'link', 'client']);
export const loginMethodType = pgEnum('login_method_type', ['email', 'phone', 'google', 'dev', 'apple']);

// ───────────── Column helpers ─────────────

const id = () => uuid('id').primaryKey().defaultRandom();
const timestamptz = (name: string) => timestamp(name, { withTimezone: true });
const createdAt = () => timestamptz('created_at').notNull().defaultNow();
const updatedAt = () =>
  timestamptz('updated_at')
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date());
const decimal = (name: string, precision: number, scale: number) =>
  numeric(name, { precision, scale, mode: 'number' });

/** Nutrient columns shared by foods, plan items and logged items. */
const nutrients = () => ({
  caloriesKcal: decimal('calories_kcal', 7, 1).notNull(),
  proteinG: decimal('protein_g', 6, 1).notNull().default(0),
  carbsG: decimal('carbs_g', 6, 1).notNull().default(0),
  fatG: decimal('fat_g', 6, 1).notNull().default(0),
  sugarG: decimal('sugar_g', 6, 1),
  fiberG: decimal('fiber_g', 6, 1),
  sodiumMg: decimal('sodium_mg', 7, 1),
});

// ───────────── Users ─────────────

// Who can sign in. One row per person; an email, a phone number and a Google account can
// all point at the same row.
export const users = pgTable(
  'users',
  {
    id: id(),
    email: text('email'), // lower case
    phone: text('phone'), // E.164, e.g. +919876543210
    googleSub: text('google_sub'), // Google's permanent id for the account
    appleSub: text('apple_sub'), // Apple's permanent id for the account
    emailVerifiedAt: timestamptz('email_verified_at'),
    phoneVerifiedAt: timestamptz('phone_verified_at'),
    lastLoginAt: timestamptz('last_login_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    uniqueIndex('users_email_key').on(t.email),
    uniqueIndex('users_phone_key').on(t.phone),
    uniqueIndex('users_google_sub_key').on(t.googleSub),
    uniqueIndex('users_apple_sub_key').on(t.appleSub),
  ],
);

// One-time sign-in codes. Only a keyed hash of the code is stored, never the code.
export const otpCodes = pgTable(
  'otp_codes',
  {
    id: id(),
    channel: otpChannelType('channel').notNull(),
    target: text('target').notNull(), // the email address or phone number the code went to
    // login = signing in; link = a signed-in user adding this email / phone to their account;
    // client = a dietitian adding the owner of this email as a client
    purpose: otpPurposeType('purpose').notNull().default('login'),
    // Who asked: the user for a link code, the dietitian for a client code. Null for sign-in codes.
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    codeHash: text('code_hash').notNull(),
    expiresAt: timestamptz('expires_at').notNull(),
    attempts: smallint('attempts').notNull().default(0), // wrong or right guesses made so far
    consumedAt: timestamptz('consumed_at'), // used, replaced by a newer code, or not delivered
    ip: text('ip'),
    createdAt: createdAt(),
  },
  t => [index('otp_codes_target_idx').on(t.target, t.createdAt)],
);

// One row per signed-in app. The app holds the refresh token; we hold its hash.
export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    method: loginMethodType('method').notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull(),
    // The token handed out before the current one, still accepted so a reply lost on a bad
    // connection does not sign the user out.
    previousTokenHash: text('previous_token_hash'),
    ip: text('ip'), // at sign-in
    lastIp: text('last_ip'), // at the latest refresh
    userAgent: text('user_agent'),
    platform: text('platform'), // ios | android | web
    deviceModel: text('device_model'),
    appVersion: text('app_version'),
    createdAt: createdAt(),
    lastUsedAt: timestamptz('last_used_at').notNull().defaultNow(),
    expiresAt: timestamptz('expires_at'), // null = until the user signs out
    revokedAt: timestamptz('revoked_at'),
    revokedReason: text('revoked_reason'), // logout | suspended | login_blocked | expired
  },
  t => [
    uniqueIndex('sessions_refresh_token_hash_key').on(t.refreshTokenHash),
    index('sessions_previous_token_hash_idx').on(t.previousTokenHash),
    index('sessions_user_idx').on(t.userId),
  ],
);

// Append-only record of what happened around signing in, for support and security review.
export const authEvents = pgTable(
  'auth_events',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    sessionId: uuid('session_id'),
    type: text('type').notNull(), // signup | login | otp_sent | otp_failed | identity_added | logout | sessions_revoked | refresh_rejected
    method: text('method'), // email | phone | google | dev
    target: text('target'), // email or phone the event was about, when there is no user yet
    ip: text('ip'),
    userAgent: text('user_agent'),
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  t => [index('auth_events_user_idx').on(t.userId, t.createdAt), index('auth_events_target_idx').on(t.target, t.createdAt)],
);

// Same id as users; the row is created together with the user.
export const profiles = pgTable(
  'profiles',
  {
  id: uuid('id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  // Both optional: the user adds them in their profile when they wish.
  firstName: text('first_name'),
  lastName: text('last_name'),
  // The name others see. Kept as typed; no two may be the same, whatever the letter case
  // (the unique index below). Null on accounts made before usernames existed.
  username: text('username'),
  dateOfBirth: date('date_of_birth'),
  sex: sexType('sex'),
  heightCm: decimal('height_cm', 5, 2),
  activityLevel: activityLevelType('activity_level'),
  dietPreference: dietPreferenceType('diet_preference').notNull().default('no_preference'),
  unitSystem: unitSystemType('unit_system').notNull().default('metric'),
  timezone: text('timezone').notNull().default('UTC'), // IANA name, e.g. Asia/Kolkata
  avatarPath: text('avatar_path'),
  status: accountStatusType('status').notNull().default('active'),
  suspendedAt: timestamptz('suspended_at'),
  suspendedBy: suspendedByType('suspended_by'),
  suspensionReason: text('suspension_reason'),
  onboardingCompletedAt: timestamptz('onboarding_completed_at'),
  // When the user ticked "I agree" to the terms and the privacy policy, and the versions they
  // were shown (each one's "last updated" date). Null: never agreed, as with a client set up by a dietitian.
  termsAcceptedAt: timestamptz('terms_accepted_at'),
  termsVersion: text('terms_version'),
  privacyVersion: text('privacy_version'),
  // Free-form onboarding answers (habits, motivation, ...): questions can change without a migration.
  onboardingAnswers: jsonb('onboarding_answers').$type<Record<string, unknown>>(),
  // Food allergies (lib/health ALLERGENS) and health levels, low, normal or high (CONDITIONS): the app warns
  // before logging food that may not suit them. Told by the user; never a diagnosis.
  allergies: text('allergies').array().notNull().default(sql`'{}'::text[]`),
  healthConditions: jsonb('health_conditions').$type<HealthConditions>().notNull().default({}),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
  },
  t => [uniqueIndex('profiles_username_key').on(sql`lower(${t.username})`)],
);

/** First and last name as one, for the few places that show a whole name (the control panel). Not stored. */
export const profileWholeName = sql<string | null>`nullif(btrim(coalesce(${profiles.firstName}, '') || ' ' || coalesce(${profiles.lastName}, '')), '')`;

export const weightLogs = pgTable(
  'weight_logs',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    weightKg: decimal('weight_kg', 5, 2).notNull(),
    loggedOn: date('logged_on').notNull(),
    remarks: text('remarks'),
    createdAt: createdAt(),
  },
  t => [unique('weight_logs_user_day_key').on(t.userId, t.loggedOn)],
);

export const nutritionGoals = pgTable(
  'nutrition_goals',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    goalType: goalKind('goal_type').notNull(),
    targetWeightKg: decimal('target_weight_kg', 5, 2),
    weeklyPaceKg: decimal('weekly_pace_kg', 3, 2),
    caloriesKcal: integer('calories_kcal').notNull(),
    proteinG: decimal('protein_g', 6, 1).notNull(),
    carbsG: decimal('carbs_g', 6, 1).notNull(),
    fatG: decimal('fat_g', 6, 1).notNull(),
    sugarG: decimal('sugar_g', 6, 1),
    fiberG: decimal('fiber_g', 6, 1),
    sodiumMg: decimal('sodium_mg', 7, 1),
    isCustom: boolean('is_custom').notNull().default(false), // user overrode calculated targets
    effectiveFrom: date('effective_from').notNull(),
    effectiveTo: date('effective_to'), // null = currently active
    createdAt: createdAt(),
  },
  t => [
    index('nutrition_goals_user_from_idx').on(t.userId, t.effectiveFrom),
    // one active goal per user
    uniqueIndex('nutrition_goals_one_active_idx').on(t.userId).where(sql`${t.effectiveTo} is null`),
    check('nutrition_goals_dates_check', sql`${t.effectiveTo} is null or ${t.effectiveTo} >= ${t.effectiveFrom}`),
  ],
);

// ───────────── Foods ─────────────

export const foods = pgTable(
  'foods',
  {
    id: id(),
    ownerUserId: uuid('owner_user_id').references(() => profiles.id, { onDelete: 'cascade' }), // null for system foods
    source: foodSourceType('source').notNull(),
    name: text('name').notNull(),
    brand: text('brand'),
    servingQty: decimal('serving_qty', 8, 2).notNull().default(1),
    servingUnit: text('serving_unit').notNull(), // e.g. piece, bowl, cup, g
    servingGrams: decimal('serving_grams', 8, 2),
    ...nutrients(), // per one serving
    barcode: text('barcode'), // packaged products only
    // For the health rating (lib/rating.ts). Not tracked in meals or goals.
    saturatedFatG: decimal('saturated_fat_g', 7, 2), // per one serving
    isBeverage: boolean('is_beverage').notNull().default(false),
    fruitVegPct: smallint('fruit_veg_pct'), // share of fruit, vegetables and legumes, 0 to 100
    nutriGrade: text('nutri_grade'), // A to E from the product database, when it has one
    // Which Nutri-Score scale the product database puts it on (drink, water, cheese, redMeat,
    // fats or general); null when it has not said, and the rating tells it from the name.
    nutriKind: text('nutri_kind'),
    // The health rating out of 5, worked out by lib/rating.ts whenever the food is saved, so the
    // database can rank and filter by it. Null when the food cannot be rated.
    ratingScore: decimal('rating_score', 3, 1),
    // Packaged products only, from the product database (lib/productLookup.ts).
    category: text('category'), // the app's shelf: biscuits, drinks, snacks, ...
    novaGroup: smallint('nova_group'), // 1 unprocessed to 4 ultra-processed
    additives: text('additives').array(), // E-numbers; null when the ingredients are not on record
    ingredients: text('ingredients'),
    detailsCheckedAt: timestamptz('details_checked_at'), // when the four above were last fetched for this product
    // For the "What to eat?" ideas (db/seed/healthyIdeas.ts). Null on foods that are not ideas.
    mealTypes: text('meal_types').array(), // breakfast | lunch | dinner | snack
    dietType: text('diet_type'), // vegan | veg | egg | nonveg
    allergens: text('allergens').array(), // lib/health ALLERGENS, from the pack's label; null when not on record
    isEasy: boolean('is_easy'), // quick and simple to make
    prepMinutes: smallint('prep_minutes'),
    imageUrl: text('image_url'), // public address of a photo of the food
    imageCredit: text('image_credit'), // page that credits the photo
    // Products an AI found on the web for a barcode nobody else knew: the sites it read them
    // from. Null on every other food.
    aiSources: text('ai_sources').array(),
    isVerified: boolean('is_verified').notNull().default(false),
    // "Front" foods: products the team collected and checked itself. Lists of ratings show
    // them before the rest of the catalogue.
    isFeatured: boolean('is_featured').notNull().default(false),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    index('foods_owner_idx').on(t.ownerUserId),
    index('foods_featured_rating_idx').on(t.isFeatured, t.ratingScore),
    index('foods_barcode_idx').on(t.barcode),
    index('foods_rating_idx').on(t.ratingScore),
    index('foods_category_rating_idx').on(t.category, t.ratingScore),
    check('foods_system_has_no_owner_check', sql`(${t.source} = 'system') = (${t.ownerUserId} is null)`),
  ],
);

export const favoriteFoods = pgTable(
  'favorite_foods',
  {
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    createdAt: createdAt(),
  },
  t => [primaryKey({ columns: [t.userId, t.foodId] })],
);

// ───────────── AI ─────────────

export const aiAnalyses = pgTable(
  'ai_analyses',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    inputType: aiInputKind('input_type').notNull(),
    inputMethod: inputMethodType('input_method').notNull(),
    inputText: text('input_text'),
    imagePath: text('image_path'), // path in private storage bucket
    status: aiStatusType('status').notNull().default('pending'),
    provider: text('provider'), // which AI provider answered, e.g. sarvam
    model: text('model'),
    resultItems: jsonb('result_items'),
    errorMessage: text('error_message'),
    inputTokens: integer('input_tokens'),
    outputTokens: integer('output_tokens'),
    latencyMs: integer('latency_ms'),
    // Made by the app for one request. Sent again with the same id (the phone lost the
    // connection while waiting), the answer already worked out is returned, not paid for twice.
    clientRequestId: uuid('client_request_id'),
    // A photo that auto-scan found in the gallery, not one the user chose. These have an
    // allowance of their own (AI_AUTOSCAN_DAILY_QUOTA) and do not use up AI_DAILY_QUOTA.
    autoScan: boolean('auto_scan').notNull().default(false),
    createdAt: createdAt(),
  },
  t => [index('ai_analyses_user_created_idx').on(t.userId, t.createdAt), unique('ai_analyses_user_request_key').on(t.userId, t.clientRequestId)],
);

// ───────────── Meal plans ─────────────

export const mealPlans = pgTable(
  'meal_plans',
  {
    id: id(),
    ownerUserId: uuid('owner_user_id').references(() => profiles.id, { onDelete: 'cascade' }), // null for system templates
    name: text('name').notNull(),
    description: text('description'),
    isTemplate: boolean('is_template').notNull().default(false),
    durationDays: smallint('duration_days').notNull().default(7), // plan repeats after this many days
    // Who made it, when that is not the owner: a dietitian making a plan for a client.
    createdByUserId: uuid('created_by_user_id').references(() => profiles.id, { onDelete: 'set null' }),
    // A dietitian's reusable plan: kept in her plan library, out of her own meal plans, and sent to clients as copies.
    isLibrary: boolean('is_library').notNull().default(false),
    // The library plan a client's plan was sent from.
    sourcePlanId: uuid('source_plan_id').references((): AnyPgColumn => mealPlans.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [index('meal_plans_owner_idx').on(t.ownerUserId), index('meal_plans_source_idx').on(t.sourcePlanId)],
);

export const mealPlanItems = pgTable(
  'meal_plan_items',
  {
    id: id(),
    mealPlanId: uuid('meal_plan_id')
      .notNull()
      .references(() => mealPlans.id, { onDelete: 'cascade' }),
    dayIndex: smallint('day_index').notNull(), // 1..duration_days
    mealType: mealKind('meal_type').notNull(),
    foodId: uuid('food_id').references(() => foods.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    quantity: decimal('quantity', 8, 2).notNull(),
    unit: text('unit').notNull(),
    grams: decimal('grams', 8, 2),
    ...nutrients(),
    // How to cook or prepare it, when the plan's maker wants it done a certain way. Shown behind a small icon.
    cookingInstructions: text('cooking_instructions'),
    sortOrder: smallint('sort_order').notNull().default(0),
  },
  t => [index('meal_plan_items_plan_day_idx').on(t.mealPlanId, t.dayIndex, t.mealType)],
);

export const userMealPlans = pgTable(
  'user_meal_plans',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    mealPlanId: uuid('meal_plan_id')
      .notNull()
      .references(() => mealPlans.id, { onDelete: 'cascade' }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: createdAt(),
  },
  t => [
    index('user_meal_plans_user_idx').on(t.userId),
    // one active plan per user
    uniqueIndex('user_meal_plans_one_active_idx').on(t.userId).where(sql`${t.isActive}`),
  ],
);

// ───────────── Meal logs ─────────────

export const mealLogs = pgTable(
  'meal_logs',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    mealType: mealKind('meal_type').notNull(),
    logDate: date('log_date').notNull(), // calendar day in the user's local timezone
    loggedAt: timestamptz('logged_at').notNull().defaultNow(),
    inputMethod: inputMethodType('input_method').notNull(),
    title: text('title'),
    remarks: text('remarks'),
    photoPath: text('photo_path'),
    isFavorite: boolean('is_favorite').notNull().default(false), // shown on the log screen for one-tap re-logging
    aiAnalysisId: uuid('ai_analysis_id').references(() => aiAnalyses.id, { onDelete: 'set null' }),
    mealPlanItemId: uuid('meal_plan_item_id').references(() => mealPlanItems.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  t => [
    index('meal_logs_user_date_idx').on(t.userId, t.logDate),
    index('meal_logs_user_logged_at_idx').on(t.userId, t.loggedAt),
  ],
);

export const mealLogItems = pgTable(
  'meal_log_items',
  {
    id: id(),
    mealLogId: uuid('meal_log_id')
      .notNull()
      .references(() => mealLogs.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }), // denormalised for fast aggregation
    foodId: uuid('food_id').references(() => foods.id, { onDelete: 'set null' }), // null for one-off AI items
    // name and nutrients are a snapshot taken at log time
    name: text('name').notNull(),
    quantity: decimal('quantity', 8, 2).notNull(),
    unit: text('unit').notNull(),
    grams: decimal('grams', 8, 2),
    ...nutrients(),
    aiConfidence: decimal('ai_confidence', 3, 2),
    sortOrder: smallint('sort_order').notNull().default(0),
    createdAt: createdAt(),
  },
  t => [
    index('meal_log_items_meal_idx').on(t.mealLogId),
    index('meal_log_items_user_idx').on(t.userId),
    check('meal_log_items_confidence_check', sql`${t.aiConfidence} is null or ${t.aiConfidence} between 0 and 1`),
  ],
);

// ───────────── Settings, water, devices ─────────────

// One row per user, created on first read. Reminders themselves are scheduled on the device.
/** When the user plans to eat each meal, as local HH:MM. Null: no reminder for that meal. */
export interface MealTimes {
  breakfast: string | null;
  lunch: string | null;
  snack: string | null;
  dinner: string | null;
}

export const DEFAULT_MEAL_TIMES: MealTimes = { breakfast: '08:30', lunch: '13:00', snack: '17:00', dinner: '20:30' };

/** One medicine the user wants to be reminded of: what it is, and when, as local HH:MM. */
export interface Medicine {
  name: string;
  time: string;
}

export const userSettings = pgTable('user_settings', {
  userId: uuid('user_id')
    .primaryKey()
    .references(() => profiles.id, { onDelete: 'cascade' }),
  waterGoalMl: integer('water_goal_ml').notNull().default(2500),
  // New users get reminders from the start: water three times a day (09:00, 14:00, 19:00) and each meal.
  waterReminderEnabled: boolean('water_reminder_enabled').notNull().default(true),
  waterReminderIntervalMin: smallint('water_reminder_interval_min').notNull().default(300),
  waterReminderStart: time('water_reminder_start').notNull().default('09:00'), // local time
  waterReminderEnd: time('water_reminder_end').notNull().default('19:00'),
  waterReminderStyle: reminderStyleType('water_reminder_style').notNull().default('notification'),
  // Whether a reminder makes a sound or only shows (and an alarm or call only vibrates). On unless switched off.
  waterReminderSound: boolean('water_reminder_sound').notNull().default(true),
  // Meal reminders ring on the phone, like the water ones; the server only keeps the times.
  mealReminderEnabled: boolean('meal_reminder_enabled').notNull().default(true),
  // A quiet notification or an alarm; there is no call-style reminder for a meal.
  mealReminderStyle: reminderStyleType('meal_reminder_style').notNull().default('notification'),
  mealReminderSound: boolean('meal_reminder_sound').notNull().default(true),
  mealTimes: jsonb('meal_times').$type<MealTimes>().notNull().default(DEFAULT_MEAL_TIMES),
  // Medicine reminders ring on the phone too; the server keeps the list.
  medicineReminderEnabled: boolean('medicine_reminder_enabled').notNull().default(false),
  medicineReminderStyle: reminderStyleType('medicine_reminder_style').notNull().default('notification'),
  medicineReminderSound: boolean('medicine_reminder_sound').notNull().default(true),
  medicines: jsonb('medicines').$type<Medicine[]>().notNull().default([]),
  // How long "Snooze" on an alarm or a call-style reminder waits before it rings again.
  reminderSnoozeMin: smallint('reminder_snooze_min').notNull().default(10),
  dailyReportEmail: boolean('daily_report_email').notNull().default(true),
  dailyReportPush: boolean('daily_report_push').notNull().default(true),
  dailyReportTime: time('daily_report_time').notNull().default('21:00'), // local time
  lastDailyReportDate: date('last_daily_report_date'), // local day the report was last sent for
  reportFormat: reportFormatType('report_format').notNull().default('image'), // how the app saves and shares a report
  updatedAt: updatedAt(),
});

export const waterLogs = pgTable(
  'water_logs',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    amountMl: integer('amount_ml').notNull(),
    logDate: date('log_date').notNull(), // calendar day in the user's local timezone
    loggedAt: timestamptz('logged_at').notNull().defaultNow(),
  },
  t => [index('water_logs_user_date_idx').on(t.userId, t.logDate)],
);

// Calories burned: a sport or activity, a day's steps, or a number the user typed.
// The app estimates calories_kcal and the user confirms it, so it is stored as given.
export const exerciseLogs = pgTable(
  'exercise_logs',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    // What was done: one of the app's activity keys (badminton, steps, manual, ...), which the
    // app turns into a label and an icon, or the user's own words for something not on the list.
    activity: text('activity').notNull(),
    // The user's own name for this one entry ("Sunday morning walk"); null when they gave none.
    // A tracked run or walk keeps its name on runs.title instead.
    title: text('title'),
    intensity: text('intensity'), // light | moderate | vigorous; null for steps and manual entries
    durationMin: integer('duration_min'),
    steps: integer('steps'),
    caloriesKcal: decimal('calories_kcal', 8, 2).notNull(),
    logDate: date('log_date').notNull(), // calendar day in the user's local timezone
    loggedAt: timestamptz('logged_at').notNull().defaultNow(),
  },
  t => [index('exercise_logs_user_date_idx').on(t.userId, t.logDate)],
);

// What kind of fast a day was:
// - full: no food all day, water and plain tea allowed
// - nirjala: no food and no water
// - vrat: a religious fast on fruit and permitted foods (phalahar); its meals are logged as usual
// - intermittent: a timed fast (16:8 and the like), started and ended with a timer
export const fastKind = pgEnum('fast_kind', ['full', 'nirjala', 'vrat', 'intermittent']);

// A fast. A day with one counts as logged for the streak even with no meal, and a full or
// nirjala fast is not counted as a missed calorie (or, nirjala, water) goal. One per person
// per day: a timed fast belongs to the day it started on.
export const fasts = pgTable(
  'fasts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    kind: fastKind('kind').notNull(),
    fastDate: date('fast_date').notNull(), // calendar day in the user's local timezone
    // A timed fast: when it started, and when it ended (null while it is still going).
    startedAt: timestamptz('started_at'),
    endedAt: timestamptz('ended_at'),
    // The hours a timed fast is aiming for (16 for 16:8); null for a day's fast.
    targetHours: smallint('target_hours'),
    createdAt: timestamptz('created_at').notNull().defaultNow(),
  },
  t => [
    uniqueIndex('fasts_user_date_key').on(t.userId, t.fastDate),
    check('fasts_target_hours_range', sql`${t.targetHours} is null or ${t.targetHours} between 1 and 72`),
    check('fasts_ended_after_start', sql`${t.endedAt} is null or ${t.startedAt} is null or ${t.endedAt} >= ${t.startedAt}`),
  ],
);

/** One reading of the phone's location on a run. */
export interface RoutePoint {
  lat: number;
  lng: number;
  /** When it was taken, in ms since 1970. */
  t: number;
  /** Goes up by one after each pause, so the line is not drawn across the gap. */
  seg: number;
  /** Height above sea level in metres, when the phone gave one. */
  alt?: number;
}

// A run tracked with the phone's location. Its calories are an exercise_logs row, so the
// day's totals need no second source; removing either one removes both.
// The id is made by the app, so a run finished offline can be sent again safely.
export const runs = pgTable(
  'runs',
  {
    id: uuid('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    exerciseLogId: uuid('exercise_log_id')
      .notNull()
      .references(() => exerciseLogs.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    startedAt: timestamptz('started_at').notNull(),
    logDate: date('log_date').notNull(), // calendar day in the user's local timezone
    distanceM: integer('distance_m').notNull(),
    durationS: integer('duration_s').notNull(), // time spent moving, without the pauses
    caloriesKcal: decimal('calories_kcal', 8, 2).notNull(),
    route: jsonb('route').$type<RoutePoint[]>().notNull(), // thinned by the app to a few hundred points
    steps: integer('steps'), // counted by the phone during the run; null when it could not count
    elevationGainM: integer('elevation_gain_m'), // metres climbed; null when the phone gave no heights
    maxSpeedKmh: decimal('max_speed_kmh', 5, 1), // fastest stretch of a few seconds; null on older runs
    maxElevationM: integer('max_elevation_m'), // highest point above sea level; null when the phone gave no heights
    createdAt: createdAt(),
  },
  t => [index('runs_user_started_idx').on(t.userId, t.startedAt), unique('runs_exercise_log_key').on(t.exerciseLogId)],
);

// ───────────── Control panel ─────────────

// Tables only the control panel uses are named cp_*, to tell them from the app's own.

// Who may use the control panel, and as what. Separate from the app's users: a panel user
// signs in with Google and must already have a row here. The first owners are added by a migration.
export const panelUsers = pgTable('cp_users', {
  id: id(),
  email: text('email').notNull().unique(), // lower case; the Google address they sign in with
  name: text('name'),
  role: text('role').notNull(), // owner | admin | editor | support | viewer (panel/panelAuth.ts)
  googleSub: text('google_sub'), // set on first sign-in; a different Google account with the same address is refused
  isActive: boolean('is_active').notNull().default(true),
  lastLoginAt: timestamptz('last_login_at'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

// The control panel's own settings, changed in the panel. Today one key: org_code, the
// organisation word that has to be typed before the sign-in page offers Google.
export const panelSettings = pgTable('cp_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
  updatedAt: updatedAt(),
});

// What was done in the control panel, by whom. Sign-in attempts are kept here too.
export const panelAudit = pgTable(
  'cp_audit',
  {
    id: id(),
    panelUserId: uuid('panel_user_id').references(() => panelUsers.id, { onDelete: 'set null' }),
    actor: text('actor'), // the email at the time, kept when the panel user is later removed
    action: text('action').notNull(), // e.g. login, login_refused, account.suspend, catalogue.update
    target: text('target'), // what it was done to: an id, a barcode, an email
    detail: jsonb('detail').$type<Record<string, unknown>>(),
    ip: text('ip'),
    createdAt: createdAt(),
  },
  t => [index('cp_audit_created_idx').on(t.createdAt)],
);

// ───────────── Picks of the day, feature switches ─────────────

// The meal and the snack product recommended on a given day, chosen in the control panel.
// A day with nothing scheduled gets an automatic pick (pickService.ts).
export const dailyPicks = pgTable(
  'daily_picks',
  {
    id: id(),
    kind: text('kind').notNull(), // meal | product
    pickDate: date('pick_date').notNull(),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    note: text('note'), // a line shown with the pick, e.g. why it was chosen
    videoUrl: text('video_url'), // a YouTube video for the pick, e.g. how to cook the meal of the day
    buyUrl: text('buy_url'), // where the product of the day can be bought; the app's "Buy now" opens it
    createdAt: createdAt(),
  },
  t => [unique('daily_picks_kind_date_key').on(t.kind, t.pickDate), check('daily_picks_kind_check', sql`${t.kind} in ('meal', 'product')`)],
);

// Parts of the app that can be switched off from the control panel. A key with no row is on.
export const featureFlags = pgTable('feature_flags', {
  key: text('key').primaryKey(),
  enabled: boolean('enabled').notNull(),
  updatedAt: updatedAt(),
});

// Server settings changed without a new deploy (lib/properties.ts lists them all). A row is
// for one environment (APP_ENV: development, staging, production, ...) or for 'all' of them;
// only active rows count, the environment's own before 'all', and with neither the .env
// value is used. Keys and passwords stay in .env, never here.
export const systemProperties = pgTable(
  'system_properties',
  {
    id: id(),
    key: text('key').notNull(),
    environment: text('environment').notNull().default('all'),
    value: text('value').notNull(),
    active: boolean('active').notNull().default(true),
    note: text('note'), // why it is set this way
    updatedBy: text('updated_by'), // the panel user's email
    updatedAt: updatedAt(),
  },
  t => [unique('system_properties_key_env_key').on(t.key, t.environment)],
);

// Push-notification tokens, one per installed app.
export const pushTokens = pgTable(
  'push_tokens',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    token: text('token').notNull().unique(),
    platform: devicePlatformType('platform').notNull(),
    createdAt: createdAt(),
    lastSeenAt: timestamptz('last_seen_at').notNull().defaultNow(),
  },
  t => [index('push_tokens_user_idx').on(t.userId)],
);

// ───────────── Community ─────────────

/** What a shared meal looked like when it was posted; later edits to the meal do not change it. */
export interface CommunityMealSnapshot {
  mealType: 'breakfast' | 'lunch' | 'dinner' | 'snack';
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  fiberG?: number; // missing on posts made before fibre was kept
  items: string[];
  // true: the app draws the numbers as tiles on the photo; false: the poster chose to show none.
  // Missing on older posts, which show them as a line of text.
  showNutrition?: boolean;
}

/** A shared run or walk as it was when it was posted. */
export interface CommunityRunSnapshot {
  kind: 'run' | 'walk' | 'ride';
  title: string;
  distanceM: number;
  durationS: number;
  caloriesKcal: number;
}

// The feed every signed-in user sees. Only a picture the user chose to post is stored here
// (public "community" bucket); ordinary meal photos are still never kept. A shared report
// has no picture at all: its data is stored and drawn when it is looked at.
export const communityPosts = pgTable(
  'community_posts',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    kind: communityPostKind('kind').notNull(),
    message: text('message'),
    imagePath: text('image_path'), // path in the public community bucket
    meal: jsonb('meal').$type<CommunityMealSnapshot>(), // meal posts only
    run: jsonb('run').$type<CommunityRunSnapshot>(), // run posts only
    // Report posts: the day's report as data. The app draws it; no picture of it is kept.
    report: jsonb('report').$type<ReportSnapshot>(),
    logDate: date('log_date'), // the day a report covers, or a run was on
    // Millisecond precision, so the feed cursor can carry the exact value.
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
  },
  t => [
    index('community_posts_feed_idx').on(t.createdAt.desc(), t.id.desc()),
    index('community_posts_user_created_idx').on(t.userId, t.createdAt),
  ],
);

// A photo a user sent in for a food that has none. The team looks at it and, if it is good,
// makes it the food's picture; until then it only waits here.
export const foodPhotos = pgTable(
  'food_photos',
  {
    id: id(),
    foodId: uuid('food_id')
      .notNull()
      .references(() => foods.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    imagePath: text('image_path').notNull(), // path in the public community bucket
    status: text('status').notNull().default('pending'), // pending | approved | rejected
    createdAt: createdAt(),
  },
  t => [
    index('food_photos_user_created_idx').on(t.userId, t.createdAt),
    index('food_photos_food_idx').on(t.foodId),
    check('food_photos_status_check', sql`${t.status} in ('pending', 'approved', 'rejected')`),
  ],
);

// What people say under a post. Short, plain text.
export const communityPostComments = pgTable(
  'community_post_comments',
  {
    id: id(),
    postId: uuid('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    createdAt: createdAt(),
  },
  t => [index('community_post_comments_post_idx').on(t.postId, t.createdAt)],
);

export const communityPostLikes = pgTable(
  'community_post_likes',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    // Which of the reactions the like is (lib/community.ts); the heart is the plain like.
    reaction: text('reaction').notNull().default('❤️'),
    createdAt: createdAt(),
  },
  t => [primaryKey({ columns: [t.postId, t.userId] })],
);

// A user flagging a post. The post is hidden from that user; reviewing flags is done by hand.
export const communityPostReports = pgTable(
  'community_post_reports',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => communityPosts.id, { onDelete: 'cascade' }),
    userId: uuid('user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    reason: text('reason'),
    createdAt: createdAt(),
  },
  t => [primaryKey({ columns: [t.postId, t.userId] })],
);

// ───────────── Sharing reports between users ─────────────

// A day's report one user sent to another. The report is kept as it was when it was shared.
// `auto` marked the ones that used to reach a dietitian by themselves; nothing sets it any more.
export const reportShares = pgTable(
  'report_shares',
  {
    id: id(),
    fromUserId: uuid('from_user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    toUserId: uuid('to_user_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    reportDate: date('report_date').notNull(), // the day the report covers
    report: jsonb('report').$type<ReportSnapshot>().notNull(),
    auto: boolean('auto').notNull().default(false),
    seenAt: timestamptz('seen_at'), // when the receiver first opened it
    createdAt: createdAt(),
  },
  t => [
    // One report per day between two people: sharing the day again replaces it.
    unique('report_shares_once_key').on(t.fromUserId, t.toUserId, t.reportDate),
    index('report_shares_to_idx').on(t.toUserId, t.createdAt),
    index('report_shares_from_idx').on(t.fromUserId, t.createdAt),
  ],
);

// Who is a dietitian: the email they sign in with, put here by the team.
export const dietitians = pgTable('dietitians', {
  email: text('email').primaryKey(), // lower case
  name: text('name'),
  createdAt: createdAt(),
});

// A dietitian and a client. The link is made when the client's one-time code is entered by
// the dietitian, which is the client's agreement, so it is active from the start.
export const dietitianClients = pgTable(
  'dietitian_clients',
  {
    dietitianId: uuid('dietitian_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    status: text('status').notNull().default('active'), // always "active" now; "pending" was the old ask-and-accept flow
    acceptedAt: timestamptz('accepted_at'),
    notes: text('notes'), // the dietitian's private notes about the client
    createdAt: createdAt(),
  },
  t => [primaryKey({ columns: [t.dietitianId, t.clientId] }), index('dietitian_clients_client_idx').on(t.clientId)],
);

// A dietitian's referral code, e.g. PRIYA-7K3Q: a client who enters it (or opens its link)
// becomes her client after agreeing. One active code each; making a new one retires the
// old, which is kept so an old link says the code no longer works rather than "not found".
export const dietitianReferralCodes = pgTable(
  'dietitian_referral_codes',
  {
    code: text('code').primaryKey(), // upper case
    dietitianId: uuid('dietitian_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    retiredAt: timestamptz('retired_at'),
  },
  t => [uniqueIndex('dietitian_referral_codes_active_key').on(t.dietitianId).where(sql`${t.active}`)],
);

// Who joined a dietitian with her code, and how. Kept apart from dietitian_clients so it
// outlives the link: one row each time a code makes (or remakes) a link.
export const dietitianReferrals = pgTable(
  'dietitian_referrals',
  {
    id: id(),
    dietitianId: uuid('dietitian_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    code: text('code').notNull(),
    source: text('source').notNull(), // 'profile' | 'after_onboarding' | 'link' | 'qr'
    createdAt: createdAt(),
  },
  t => [index('dietitian_referrals_dietitian_idx').on(t.dietitianId, t.createdAt), index('dietitian_referrals_client_idx').on(t.clientId)],
);

/** What a chat message can carry besides its words. */
export type ChatAttachment = { type: 'plan'; planId: string; name: string };

// Messages between a dietitian and a client. A conversation is the two people, whichever of
// them is the dietitian; the two columns record the link the message was sent under.
export const chatMessages = pgTable(
  'chat_messages',
  {
    id: id(),
    dietitianId: uuid('dietitian_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    clientId: uuid('client_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    senderId: uuid('sender_id')
      .notNull()
      .references(() => profiles.id, { onDelete: 'cascade' }),
    body: text('body').notNull(),
    reaction: text('reaction'), // one emoji, put there by the receiver
    // The earlier message of the same conversation this one answers.
    replyToId: uuid('reply_to_id').references((): AnyPgColumn => chatMessages.id, { onDelete: 'set null' }),
    // Something sent along with the words: a meal plan the dietitian made for the client.
    attachment: jsonb('attachment').$type<ChatAttachment>(),
    // Millisecond precision, so "older than this message" can be asked with the exact value.
    createdAt: timestamp('created_at', { withTimezone: true, precision: 3 }).notNull().defaultNow(),
    deliveredAt: timestamptz('delivered_at'), // the receiver's app has fetched it
    readAt: timestamptz('read_at'), // the receiver opened the conversation
  },
  t => [
    index('chat_messages_thread_idx').on(t.dietitianId, t.clientId, t.createdAt),
    index('chat_messages_client_idx').on(t.clientId, t.dietitianId, t.createdAt),
    index('chat_messages_sender_idx').on(t.senderId, t.createdAt),
  ],
);
