// Wire types, matching docs/03-lld.md. Everything is metric; dates are YYYY-MM-DD.

export type Sex = 'male' | 'female' | 'other';
export type ActivityLevel = 'sedentary' | 'light' | 'moderate' | 'active' | 'very_active';
export type DietPreference = 'no_preference' | 'vegetarian' | 'vegan' | 'eggetarian' | 'non_vegetarian';

/** The common food allergens: the ones food labels must name. */
export type Allergen = 'milk' | 'egg' | 'peanut' | 'tree_nut' | 'gluten' | 'soy' | 'fish' | 'shellfish' | 'sesame' | 'mustard' | 'sulphite' | 'celery';
export type HealthCondition = 'bloodPressure' | 'bloodSugar' | 'cholesterol' | 'uricAcid';
export type HealthLevel = 'low' | 'normal' | 'high';
export type HealthConditions = Partial<Record<HealthCondition, HealthLevel>>;
/** What a food carries in a large amount that matters for a health level. */
export type HealthConcern = 'high_sodium' | 'high_sugar' | 'high_gi' | 'high_sat_fat' | 'high_purine';
export type UnitSystem = 'metric' | 'imperial';
export type GoalType = 'lose' | 'maintain' | 'gain' | 'bulk';
export type MealType = 'breakfast' | 'lunch' | 'dinner' | 'snack';
export type InputMethod = 'typed' | 'voice' | 'camera' | 'meal_plan' | 'manual';
export type Metric = 'calories' | 'protein' | 'carbs' | 'fat' | 'sugar' | 'fiber' | 'sodium';
export type TrendRange = '7d' | '30d' | '90d';

export interface Nutrients {
  caloriesKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  sugarG?: number | null;
  fiberG?: number | null;
  sodiumMg?: number | null;
}

export type NutrientKey = keyof Nutrients;

export interface AuthUser {
  id: string;
  email: string | null;
  phone: string | null;
  status: 'active' | 'suspended';
  canReactivate: boolean;
  onboardingCompleted: boolean;
  /** True when the account may use dietitian mode. Missing from a server that does not have dietitians yet. */
  isDietitian?: boolean;
}

export interface AuthPayload {
  accessToken: string;
  refreshToken: string;
  tokenType: 'bearer';
  expiresIn: number;
  expiresAt: number | null;
  user: AuthUser;
}

export type OtpTarget = { channel: 'email'; email: string } | { channel: 'phone'; phone: string };

/** One place the account is signed in. */
export interface DeviceSession {
  id: string;
  /** The device asking. */
  current: boolean;
  method: 'email' | 'phone' | 'google' | 'apple' | 'dev';
  platform: string | null;
  deviceModel: string | null;
  appVersion: string | null;
  signedInAt: string;
  lastUsedAt: string;
}

/** What the server says after sending a code. */
export interface OtpSent {
  /** Seconds before another code may be asked for. */
  resendAfterSec?: number;
  /** Seconds the code stays valid. */
  expiresInSec?: number;
}

export interface Profile {
  /** Both optional, added by the user in their profile. */
  firstName?: string | null;
  lastName?: string | null;
  /** The name others see. No two people have the same one, whatever the letter case. Null until chosen. */
  username?: string | null;
  dateOfBirth: string | null;
  sex: Sex | null;
  heightCm: number | null;
  activityLevel: ActivityLevel | null;
  dietPreference: DietPreference;
  /** Food allergies, from lib/health ALLERGENS. Absent from older servers. */
  allergies?: Allergen[];
  /** Health levels told by the user: low, normal or high. */
  healthConditions?: HealthConditions;
  unitSystem: UnitSystem;
  timezone: string;
  avatarPath: string | null;
  onboardingCompletedAt: string | null;
  createdAt: string;
}

export interface Me {
  user: AuthUser;
  profile: Profile | null;
}

/**
 * Everything the app opens with, in one answer (GET /home). Each part is what its own route
 * returns. All but `me` are null for someone who has not finished onboarding.
 */
export interface Home {
  me: Me;
  /** The day on this phone the answer was asked for: the water and the picks are for it. */
  date: string;
  day: DayDashboard | null;
  water: WaterDay | null;
  settings: Settings | null;
  planToday: PlanToday | null;
  picks: DailyPicks | null;
  features: Features | null;
  latestWeightKg: number | null;
  aiAvailable: boolean;
  mapAvailable: boolean;
  /** The live Google map may be shown. Missing from a server from before it could be switched. */
  googleMapAvailable?: boolean;
}

export interface GoalInput extends Partial<Nutrients> {
  goalType: GoalType;
  targetWeightKg?: number | null;
  weeklyPaceKg?: number | null;
}

export interface Goal extends Nutrients {
  id: string;
  goalType: GoalType;
  targetWeightKg: number | null;
  weeklyPaceKg: number | null;
  isCustom: boolean;
  effectiveFrom: string;
  effectiveTo: string | null;
}

export interface OnboardingInput {
  /** Not asked at onboarding; added later in the profile. */
  fullName?: string;
  username?: string;
  dateOfBirth: string;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  activityLevel: ActivityLevel;
  dietPreference: DietPreference;
  unitSystem: UnitSystem;
  timezone: string;
  goal: GoalInput;
  /** Habit questions, keyed by question. */
  answers?: Record<string, string | number | boolean | string[]>;
  waterGoalMl?: number;
  allergies?: Allergen[];
  healthConditions?: HealthConditions;
  /** Ticked "I agree" to the terms and the privacy policy. The server refuses the user's own onboarding without it. */
  acceptedTerms?: true;
}

/** How a meal idea fits a way of eating. */
export type IdeaDiet = 'vegan' | 'veg' | 'egg' | 'nonveg';

export type NutriGrade = 'A' | 'B' | 'C' | 'D' | 'E';

/** The shelves packaged products are sorted onto. */
export type ProductCategory =
  | 'biscuits'
  | 'bakery'
  | 'sweets'
  | 'breakfast'
  | 'instant'
  | 'dairy'
  | 'drinks'
  | 'sauces'
  | 'snacks'
  | 'staples';

/** A food's Nutri-Score grade, shown as a score out of 5. */
export interface HealthRating {
  /** 0 to 5, in tenths: the grade, with the Nutri-Score points filling in the decimals. */
  score: number;
  /** 5 for grade A down to 1 for grade E. */
  stars: number;
  grade: NutriGrade;
  /** "official": the grade from the product database. "calculated": worked out from the nutrients. */
  source: 'official' | 'calculated';
  /**
   * True for a food that is not a packaged product (a home-cooked or restaurant dish, a loose
   * food): Nutri-Score is made for packaged foods, so the rating is only a rough guide.
   * Missing from an older server, which counts as false.
   */
  approximate?: boolean;
  /** Short reasons, e.g. "High in salt". */
  highlights: string[];
}

export interface Food extends Nutrients {
  id: string;
  source: 'system' | 'user' | 'ai';
  name: string;
  brand: string | null;
  servingQty: number;
  servingUnit: string;
  servingGrams: number | null;
  barcode?: string | null;
  /** A product the team collected and checked itself; lists show these first. */
  isFeatured?: boolean;
  /** How much of a pack people eat at one go, for a product stored per 100 g or 100 ml. An everyday amount, not a figure from the label. */
  typicalServing?: { amount: number; unit: 'g' | 'ml'; label: string } | null;
  // Used only for the health rating.
  saturatedFatG?: number | null;
  /** Drinks, including milk, are rated on a stricter scale. */
  isBeverage?: boolean;
  /** Share of fruit, vegetables and legumes, 0 to 100. */
  fruitVegPct?: number | null;
  nutriGrade?: string | null;
  // Packaged products only.
  category?: ProductCategory | null;
  /** NOVA group: 1 unprocessed, 2 cooking ingredient, 3 processed, 4 ultra-processed. */
  novaGroup?: number | null;
  /** E-numbers, e.g. "E150d". Null when the ingredients are not on record. Only on the rating page. */
  additives?: string[] | null;
  ingredients?: string | null;
  // Set on the "What to eat?" ideas.
  mealTypes?: MealType[] | null;
  dietType?: IdeaDiet | null;
  /** Allergens on the pack, "may contain" included; null when not on record. */
  allergens?: Allergen[] | null;
  /** Quick and simple to make. */
  isEasy?: boolean | null;
  prepMinutes?: number | null;
  /** A photo of the food, and the page that credits it. */
  imageUrl?: string | null;
  imageCredit?: string | null;
  /** A product the AI found on the web for its barcode: the sites it read it from. Null on every other food. */
  aiSources?: string[] | null;
  isFavorite?: boolean;
  /** Null when there is not enough information to rate the food. */
  rating?: HealthRating | null;
}

export type FoodInput = Omit<
  Food,
  | 'id'
  | 'source'
  | 'isFavorite'
  | 'rating'
  | 'barcode'
  | 'fruitVegPct'
  | 'nutriGrade'
  | 'category'
  | 'novaGroup'
  | 'additives'
  | 'ingredients'
  | 'mealTypes'
  | 'dietType'
  | 'isEasy'
  | 'prepMinutes'
  | 'imageUrl'
  | 'imageCredit'
>;

export interface FoodRatings {
  total: number;
  foods: Food[];
}

export interface CategoryCount {
  category: ProductCategory;
  /** Rated products on the shelf. */
  count: number;
  /** A couple of pack photos from the shelf, for its tile. */
  images?: string[];
}

/** Everything the rating page of one food shows. */
/** A food recommended for a day: chosen in the admin, or picked automatically when nothing was scheduled. */
export interface DailyPick {
  food: Food;
  /** A line from the team shown with the pick. */
  note: string | null;
  /** A YouTube video the team chose for the pick, e.g. how to cook the meal. */
  videoUrl?: string | null;
  /** Where the team says the product can be bought. */
  buyUrl?: string | null;
  scheduled: boolean;
}

/** Null when there is nothing to recommend, or the pick is switched off. */
export interface DailyPicks {
  date: string;
  meal: DailyPick | null;
  product: DailyPick | null;
}

/** Parts of the app the team can switch off from the control panel. */
export type FeatureKey = 'meal_of_the_day' | 'product_of_the_day' | 'food_ratings' | 'meal_ideas';
export type Features = Record<FeatureKey, boolean>;

export interface FoodRatingPage {
  food: Food;
  /** Better rated products from the same shelf, best first. */
  alternatives: Food[];
  categoryCount: number;
  /** Nothing on its shelf is rated higher. */
  isCategoryBest: boolean;
  /** This user sent a photo of it that the team has not looked at yet. */
  photoPending?: boolean;
}

/** One line of a meal: an AI draft item, a planned item or a logged item. */
export interface MealItem extends Nutrients {
  id?: string;
  foodId?: string | null;
  name: string;
  quantity: number;
  unit: string;
  grams?: number | null;
  confidence?: number | null;
  /** Vegan, veg, egg or non-veg: from the AI's reading or the product's pack. Not kept with a saved meal. */
  dietType?: IdeaDiet | null;
  /** 0 to 1: how sure the AI is of dietType. Absent for a food from the list, whose type is on record. */
  dietConfidence?: number | null;
  /** Allergens it likely contains: from the AI's reading or the pack. */
  allergens?: Allergen[] | null;
  /** What it carries that matters for a health level, as the AI read it or from the food's numbers. */
  concerns?: HealthConcern[] | null;
}

export interface Meal {
  id: string;
  mealType: MealType;
  logDate: string;
  loggedAt: string;
  inputMethod: InputMethod;
  title: string | null;
  photoPath?: string | null;
  isFavorite?: boolean;
  totals: Nutrients;
  items: MealItem[];
}

export interface MealInput {
  mealType: MealType;
  logDate?: string;
  inputMethod: InputMethod;
  title?: string | null;
  aiAnalysisId?: string | null;
  photoPath?: string | null;
  /** One of the planned items this meal was logged from, so the plan's meal counts as eaten. */
  mealPlanItemId?: string | null;
  /** When it was eaten, when that is not now: a meal found in a photo taken earlier. */
  loggedAt?: string;
  items: MealItem[];
}

export interface AnalyzeInput {
  type: 'text' | 'image';
  text?: string;
  /** The photo itself, as Base64 JPEG data. The server reads it and does not keep it. */
  imageBase64?: string;
  inputMethod: 'typed' | 'voice' | 'camera';
  mealType?: MealType;
  /** Made by the app for this one analysis, so asking again after a lost connection gets the same answer. */
  requestId?: string;
  /** A photo found in the gallery by auto-scan: it has a daily allowance of its own. */
  autoScan?: boolean;
}

export interface Analysis {
  analysisId: string;
  /** A photo of a menu gives the dishes on it, for the user to pick from. */
  kind?: 'meal' | 'menu';
  /** Empty when no food was recognised; `notes` then says why. */
  items: MealItem[];
  notes?: string | null;
}

/** What the user said, and the language it was in, as a code such as hi-IN. */
export interface Transcript {
  text: string;
  language: string | null;
}

/** The coach's answer to a meal logged by voice: its words, and the sound of them. */
export interface CoachAnswer {
  text: string;
  audioBase64: string;
  mediaType: string;
}

export interface MealSuggestion {
  title: string;
  mealType: MealType;
  reason: string;
  items: MealItem[];
}

export interface Recommendations {
  analysisId: string;
  /** AI calls left today. */
  remaining: number;
  suggestions: MealSuggestion[];
}

export type ReportFormat = 'image' | 'pdf';

/** One activity of the day, added up: two games of badminton are one entry. */
export interface ReportActivity {
  /** The app's activity key ("cycling", "running"), or the user's own words. */
  key: string;
  label: string;
  minutes: number;
  caloriesKcal: number;
  /** Metres covered, for runs and walks tracked with the app; 0 otherwise. */
  distanceM: number;
}

/** A tracked run or walk as the report shows it. */
export interface ReportRun {
  /** The run itself, on the owner's own report: tapping it opens the run. Not on a shared report. */
  id?: string;
  /** Steps counted and metres climbed, when the phone measured them. */
  steps?: number | null;
  elevationGainM?: number | null;
  /** Top speed in km/h and the highest point in metres, when measured. */
  maxSpeedKmh?: number | null;
  maxElevationM?: number | null;
  kind: RunKind;
  title: string;
  distanceM: number;
  durationS: number;
  caloriesKcal: number;
  /** The path as a shape only: [x, y] in a 100 x 100 box, one list per stretch between pauses. Never the place itself. */
  path: [number, number][][];
}

/** A day's report as data: what a shared report keeps, and what the report card is drawn from. */
export interface ReportSnapshot {
  date: string;
  firstName: string | null;
  totals: Nutrients;
  targets: Nutrients | null;
  remaining: Nutrients | null;
  water: { totalMl: number; goalMl: number; goalMet: boolean };
  exercise: { burnedKcal: number; minutes: number; steps: number };
  streak: number;
  /** One entry per meal of the day that has something logged. */
  meals: { mealType: MealType; caloriesKcal: number; foods: string[] }[];
  /** What the user did that day, and the runs and walks tracked with the app. Missing on older stored reports. */
  activities?: ReportActivity[];
  runs?: ReportRun[];
  insights: ReportInsights;
}

export type InsightKind = 'calories' | 'protein' | 'water' | 'sugar' | 'fiber' | 'sodium' | 'activity' | 'streak' | 'logging' | 'fasting';
/** `fasting`: a full or nirjala fast, a day with no food that is not judged on calories or protein. */
export type ReportStatus = 'met' | 'missed' | 'in_progress' | 'empty' | 'no_goal' | 'fasting';

export interface Insight {
  kind: InsightKind;
  text: string;
}

/** What the day's numbers say, worked out by rules on the server (no AI). */
export interface ReportInsights {
  status: ReportStatus;
  headline: string;
  /** Of calories, protein and water: how many were reached, out of how many that have a target. */
  goalsHit: number;
  goalsTotal: number;
  good: Insight[];
  bad: Insight[];
  tips: Insight[];
  motivation: string;
}

export interface DailyReport {
  date: string;
  headline: string;
  insights: ReportInsights;
  goalMet: boolean | null;
  caloriesMet: boolean;
  proteinMet: boolean;
  mealsLogged: number;
  /** The day's meals. Missing from a server that did not yet send them with the report. */
  meals?: Meal[];
  longestStreak?: number;
  totals: Nutrients;
  targets: Nutrients | null;
  remaining: Nutrients | null;
  macroSplit: NonNullable<DayDashboard['macroSplit']>;
  byMealType: NonNullable<DayDashboard['byMealType']>;
  water: NonNullable<DayDashboard['water']>;
  exercise?: DayDashboard['exercise'];
  activities?: ReportActivity[];
  runs?: ReportRun[];
  streak: number;
}

export interface DayDashboard {
  date: string;
  totals: Nutrients;
  targets: Nutrients | null;
  remaining: Nutrients | null;
  meals: Meal[];
  streak: number;
  /** The longest run of logged days there has ever been. Missing from answers saved by an older version. */
  longestStreak?: number;
  macroSplit?: Record<'protein' | 'carbs' | 'fat', { grams: number; kcal: number; percent: number }>;
  byMealType?: { mealType: MealType; totals: Nutrients }[];
  water?: { totalMl: number; goalMl: number; goalMet: boolean };
  /** Calories burned are added back to `remaining.caloriesKcal`. */
  exercise?: { burnedKcal: number; minutes: number; steps: number };
  /** The day's fast, if it is one. Missing from answers saved by an older version. */
  fast?: Fast | null;
  /** The timed fast going now, whatever day it started on. */
  activeFast?: Fast | null;
}

/**
 * What kind of fast a day was:
 * - full: no food all day, water and plain tea allowed
 * - nirjala: no food and no water
 * - vrat: a religious fast on fruit and permitted foods; its meals are logged as usual
 * - intermittent: a timed fast (16:8 and the like)
 */
export type FastKind = 'full' | 'nirjala' | 'vrat' | 'intermittent';

export interface Fast {
  id: string;
  kind: FastKind;
  fastDate: string;
  /** A timed fast: when it started and ended (null while it is going). */
  startedAt: string | null;
  endedAt: string | null;
  targetHours: number | null;
  running: boolean;
  /** How long a timed fast lasted, or has lasted so far; null for a day's fast. */
  hours: number | null;
}

export interface Trends {
  metric: Metric;
  range: TrendRange;
  target: number | null;
  average: number;
  series: { date: string; value: number }[];
}

/** Every nutrient's chart for a range, in one answer. */
export interface AllTrends {
  range: TrendRange;
  metrics: Record<Metric, Trends>;
}

export interface WeightLog {
  id: string;
  weightKg: number;
  loggedOn: string;
  remarks: string | null;
}

export interface PlanItem extends MealItem {
  dayIndex: number;
  mealType: MealType;
  /** How to cook or prepare it. Not shown on the page: a small icon on the food opens it. */
  cookingInstructions?: string | null;
}

export interface MealPlan {
  id: string;
  name: string;
  description: string | null;
  isTemplate: boolean;
  durationDays: number;
  isActive: boolean;
  /** Made for this user by their dietitian. */
  fromDietitian?: boolean;
  items?: PlanItem[];
}

export interface MealPlanInput {
  name: string;
  description?: string | null;
  durationDays: number;
  items: PlanItem[];
}

export interface PlanToday {
  /** `fromDietitian`: the plan was made by the user's dietitian, so its foods are her recommendation. */
  plan: { id: string; name: string; fromDietitian?: boolean } | null;
  dayIndex: number | null;
  meals: { mealType: MealType; items: PlanItem[]; logged: boolean }[];
}

export interface WaterDay {
  date: string;
  totalMl: number;
  goalMl: number;
  remainingMl: number;
  goalMet: boolean;
  logs: { id: string; amountMl: number; logDate: string; loggedAt: string }[];
}

export type ExerciseIntensity = 'light' | 'moderate' | 'vigorous';

export interface ExerciseLog {
  id: string;
  /** One of the app's activity keys ("badminton", "steps", "manual", ...), or the user's own words for anything else. */
  activity: string;
  /** The user's own name for this entry ("Sunday morning walk"), or the name of the tracked run or walk. Null when it has none. */
  title?: string | null;
  intensity: ExerciseIntensity | null;
  durationMin: number | null;
  steps: number | null;
  caloriesKcal: number;
  logDate: string;
  loggedAt: string;
  /** Set when this entry is a run or walk tracked with the app. */
  runId?: string | null;
}

export type ExerciseInput = Pick<ExerciseLog, 'activity' | 'caloriesKcal'> &
  Partial<Pick<ExerciseLog, 'title' | 'intensity' | 'durationMin' | 'steps' | 'logDate'>>;

export interface ExerciseDay {
  date: string;
  burnedKcal: number;
  minutes: number;
  steps: number;
  logs: ExerciseLog[];
}

/** One reading of the phone's location on a run. */
export interface RunPoint {
  lat: number;
  lng: number;
  /** When the point was taken, in ms. */
  t: number;
  /** Goes up by one after each pause, so the line is not drawn across the gap. */
  seg: number;
  /** Height above sea level in metres, when the phone gave one. */
  alt?: number;
}

export type RunKind = 'run' | 'walk' | 'ride';

/** A run tracked with the phone's location. Saving one also logs its calories as an activity. */
export interface Run {
  /** Made by the app, so a run finished offline can be sent later, and more than once. */
  id: string;
  title: string;
  startedAt: string;
  /** The day the run started. */
  logDate: string;
  distanceM: number;
  /** Time spent moving, without the pauses. */
  durationS: number;
  caloriesKcal: number;
  route: RunPoint[];
  /** Tracked as a run or as a walk. Missing on runs saved before walks existed. */
  kind?: RunKind;
  /** Steps the phone counted while it was tracked. Missing when it could not count. */
  steps?: number | null;
  /** Metres climbed. Missing when the phone gave no heights. */
  elevationGainM?: number | null;
  /** The fastest stretch of a few seconds, in km/h. Missing on runs saved before it was measured. */
  maxSpeedKmh?: number | null;
  /** The highest point above sea level, in metres. Missing when the phone gave no heights. */
  maxElevationM?: number | null;
}

export type ReminderStyle = 'notification' | 'alarm' | 'fake_call';

/** When the user plans to eat each meal, as local HH:MM. Null: no reminder for that meal. */
export type MealTimes = Record<'breakfast' | 'lunch' | 'snack' | 'dinner', string | null>;

/** One medicine to be reminded of, and when, as local HH:MM. */
export interface Medicine {
  name: string;
  time: string;
}

export interface Settings {
  waterGoalMl: number;
  waterReminderEnabled: boolean;
  waterReminderIntervalMin: number;
  /** Local time. Sent as HH:MM, returned as HH:MM:SS. */
  waterReminderStart: string;
  waterReminderEnd: string;
  waterReminderStyle: ReminderStyle;
  /** Whether reminders make a sound; off, they only show (an alarm or a call only vibrates). Missing on older data: on. */
  waterReminderSound?: boolean;
  /** Missing on data saved by an older version: treat as off, with the usual times. */
  mealReminderEnabled?: boolean;
  /** How a meal reminder arrives. Missing from answers saved by an older version, which only had the quiet kind. */
  mealReminderStyle?: 'notification' | 'alarm';
  mealReminderSound?: boolean;
  mealTimes?: MealTimes;
  /** Medicine reminders. Missing on data saved by an older version: treat as off, with no medicines. */
  medicineReminderEnabled?: boolean;
  medicineReminderStyle?: 'notification' | 'alarm';
  medicineReminderSound?: boolean;
  medicines?: Medicine[];
  /** How long Snooze waits before a reminder rings again. Missing on older data: 10 minutes. */
  reminderSnoozeMin?: number;
  dailyReportEmail: boolean;
  dailyReportPush: boolean;
  dailyReportTime: string;
  /** How a report is saved and shared from the app. Missing on data saved by an older version: treat as 'image'. */
  reportFormat?: ReportFormat;
}

export interface ProgressDay {
  date: string;
  logged: boolean;
  caloriesKcal: number;
  caloriesTarget: number | null;
  caloriesMet: boolean;
  proteinG: number;
  proteinTarget: number | null;
  proteinMet: boolean;
  waterMl: number;
  waterMet: boolean;
  burnedKcal?: number;
  goalMet: boolean;
  /** The day's fast, if it was one. A fast counts as a logged day. Missing from older answers. */
  fast?: { kind: FastKind; hours: number | null } | null;
}

export interface GoalProgress {
  from: string;
  to: string;
  waterGoalMl: number;
  summary: {
    days: number;
    daysLogged: number;
    daysGoalMet: number;
    daysCaloriesMet: number;
    daysProteinMet: number;
    daysWaterMet: number;
    averageCaloriesKcal: number;
    /** Each as of the last day, and the best run reaching into the range (counted whole). */
    loggingStreak: { current: number; best: number };
    goalStreak: { current: number; best: number };
    waterStreak: { current: number; best: number };
    /** Missing from answers saved by an older version. */
    fasting?: {
      days: number;
      byKind: Record<FastKind, number>;
      /** Timed fasts: their average and longest length in hours; null with none. */
      averageHours: number | null;
      longestHours: number | null;
    };
  };
  days: ProgressDay[];
}

// ── community ──

/** A meal photo, a day's report card, or the card of a tracked run or walk. */
export type CommunityPostKind = 'meal' | 'report' | 'run';

export interface CommunityPost {
  id: string;
  kind: CommunityPostKind;
  message: string | null;
  imageUrl: string | null;
  author: { id: string; name: string };
  /** What the meal was when it was posted. Meal posts only. */
  meal: {
    mealType: MealType;
    caloriesKcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    /** Missing on posts made before fibre was kept. */
    fiberG?: number;
    items: string[];
    /** True: the numbers are drawn as tiles on the photo. False: the poster chose to show none. Missing on older posts, which show them as a line of text. */
    showNutrition?: boolean;
  } | null;
  /** What was tracked, as it was when posted. Run posts only. */
  run: Pick<Run, 'title' | 'distanceM' | 'durationS' | 'caloriesKcal'> & { kind: RunKind } | null;
  /** The day's report as it was when shared; the app draws it. Report posts only (older ones have a picture instead). */
  report?: ReportSnapshot | null;
  /** The day a report covers, or a run was on. */
  logDate: string | null;
  likeCount: number;
  likedByMe: boolean;
  commentCount: number;
  /** The reaction this user liked it with (the heart is the plain like), or null. */
  myReaction?: string | null;
  /** The likes by reaction, most first: how many hearts, how many fires... They add up to likeCount. */
  reactions?: PostReaction[];
  /** The newest written comment, to show under the post. */
  latestComment?: { name: string; body: string } | null;
  isMine: boolean;
  createdAt: string;
}

/** One person's like on a post. */
export interface PostLike {
  user: { id: string; name: string };
  reaction: string;
  isMe: boolean;
}

export interface PostReaction {
  emoji: string;
  count: number;
  /** This user left it. */
  mine: boolean;
}

export interface CommunityComment {
  id: string;
  body: string;
  author: { id: string; name: string };
  isMine: boolean;
  /** True for the comment's writer and for the owner of the post it is under. */
  canDelete: boolean;
  createdAt: string;
}

export interface CommunityFeed {
  posts: CommunityPost[];
  nextCursor: string | null;
}

export interface CommunityPostInput {
  kind: 'meal' | 'report' | 'run';
  message?: string;
  /** The picture as Base64. Unlike an ordinary meal photo, a posted one is kept by the server. A report has none: its data is kept instead. */
  imageBase64?: string;
  mediaType?: 'image/jpeg' | 'image/png' | 'image/webp';
  mealId?: string;
  /** Meal posts: draw the meal's numbers as tiles on the photo. Off, the post shows no numbers. */
  showNutrition?: boolean;
  runId?: string;
  logDate?: string;
}

/** The privacy policy, as the server words it. The web page at /privacy is the same text. */
export interface PrivacyPolicy {
  app: string;
  operator: string;
  contactEmail: string | null;
  updated: string;
  sections: { title: string; paragraphs: string[]; points?: string[] }[];
}

/** The terms and conditions, as the server words them. The web page at /terms is the same text. */
export interface Terms extends PrivacyPolicy {
  /** The few points that matter most, shown above the full text. */
  inShort: string[];
}

/** The server's answer about a username being typed. */
export interface UsernameCheck {
  username: string;
  valid: boolean;
  available: boolean;
  reason: string | null;
  /** Names close to it that are free; empty when the name itself is. */
  suggestions: string[];
}

// ── reports shared between users, and dietitians ──

/** Another user as this one sees them. */
export interface Person {
  id: string;
  username: string | null;
  /** Their username, or a first name on an account from before usernames. */
  name: string;
}

/** What the badge on the profile button counts. */
export interface ShareSummary {
  /** Reports sent to this user that they have not opened. */
  unseen: number;
  /** Dietitians waiting for this user's answer. */
  requests: number;
}

/** One person on the other end of this user's shares. */
export interface SharePerson {
  user: Person;
  reports: number;
  unseen: number;
  latestAt: string;
}

export interface SharePeople {
  /** People who chose to send a report (or were sent one). */
  people: SharePerson[];
  /** Reports that travel by themselves between a client and their dietitian. */
  auto: SharePerson[];
}

export type ShareDirection = 'in' | 'out';

export interface ShareListItem {
  id: string;
  /** The day the report covers. */
  date: string;
  auto: boolean;
  seen: boolean;
  sharedAt: string;
}

export interface ShareList {
  user: Person;
  /** Newest day first. */
  reports: ShareListItem[];
}

export interface SharedReport {
  id: string;
  date: string;
  auto: boolean;
  sharedAt: string;
  from: Person;
  to: Person;
  isMine: boolean;
  report: ReportSnapshot;
}
