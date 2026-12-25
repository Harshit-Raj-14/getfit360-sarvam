import type { DailyReport, DayDashboard, Goal, GoalProgress, MealPlan, MealPlanInput, Person, Profile, WeightLog } from './types';

// The dietitian side of the app, and the chat between a dietitian and a client.
// The server's routes are /dietitian/* and /chat/* (server/src/v1/routes/dietitianRoutes.ts, chatRoutes.ts).

/** Which face of the app a dietitian is using on this phone: their own tracking, or their practice. */
export type AppMode = 'self' | 'dietitian';

/** What GET /dietitian/me answers, for any signed-in user. */
export interface DietitianMe {
  /** True when this account may use dietitian mode. */
  isDietitian: boolean;
  /** The dietitians this user is a client of. They can see this user's diary and write to them. */
  dietitians: { user: Person; since: string }[];
}

/** A dietitian's referral code, e.g. PRIYA-7K3Q. The server's routes are /referrals/* (referralRoutes.ts). */
export interface ReferralCode {
  code: string;
  /** The web link that opens the app on this code; null while the server has no public address. */
  url: string | null;
}

/** Where a client entered a code. Kept by the server with each referral. */
export type ReferralSource = 'profile' | 'after_onboarding' | 'link' | 'qr';

/** Who a code belongs to, shown to the client before they agree. */
export interface ReferralPreview {
  code: string;
  dietitian: Person;
  /** True when this user is already that dietitian's client. */
  alreadyLinked: boolean;
}

/** Answer to using a code: the dietitian, and this user's dietitians now. */
export interface ReferralRedeemed {
  dietitian: Person;
  alreadyLinked: boolean;
  me: DietitianMe;
}

/** One client as a dietitian's list shows them. */
export interface ClientSummary {
  user: Person & { email: string | null; firstName: string | null; lastName: string | null };
  /** False until the questions about body, goal and diet are answered, by the client or by the dietitian. */
  onboarded: boolean;
  /** When they became this dietitian's client. */
  since: string;
  /** The most recent day with a meal logged; null if they never logged. */
  lastLoggedOn: string | null;
  /** Today so far, in the client's own time zone. */
  today: { date: string; caloriesKcal: number; targetKcal: number | null; proteinG: number; mealsLogged: number; waterMl: number; waterGoalMl: number };
  /** Days in a row with a meal logged. */
  streak: number;
  /** How many of the last seven days (today included) have a meal logged. */
  daysLoggedThisWeek: number;
  /** The meal plan they follow now, whoever made it; null when they follow none. */
  plan: { id: string; name: string } | null;
  /** Messages from the client the dietitian has not read. */
  unreadMessages: number;
  /** The dietitian's private notes about this client. Never shown to the client. */
  notes: string | null;
}

/** Answer to asking for a code to be sent to a new client's email. */
export interface ClientInvite {
  email: string;
  /** True when the email already has a GetFit 360 account: verifying links it instead of creating one. */
  existingAccount: boolean;
  resendAfterSec: number;
}

/** A client's day as they see it in their diary, read live, with the day's report. */
export interface ClientDay {
  day: DayDashboard;
  report: DailyReport;
}

/** Everything on a client's page that is not a single day. */
export interface ClientOverview {
  client: ClientSummary;
  /** `allergies` and `healthConditions` are what to plan around; older servers leave them out. */
  profile: Pick<Profile, 'dateOfBirth' | 'sex' | 'heightCm' | 'activityLevel' | 'dietPreference' | 'unitSystem' | 'allergies' | 'healthConditions'>;
  goal: Goal | null;
  /** Weigh-ins of the last 90 days, oldest first. */
  weights: WeightLog[];
  /** The last 30 days: what was logged and which goals were met. */
  progress: GoalProgress;
  /** How closely they followed their plan over the last seven days. */
  adherence: PlanAdherence;
}

/** A client's following of the plan they are on, day by day since it started (seven days at most). */
export interface PlanAdherence {
  plan: { id: string; name: string } | null;
  /** The day they started following it. */
  since: string | null;
  /** Oldest first. A meal counts as followed when it was logged from the plan. */
  days: { date: string; dayIndex: number; mealsPlanned: number; mealsFollowed: number }[];
  mealsPlanned: number;
  mealsFollowed: number;
}

/** A plan in a client's list. `fromDietitian` marks the ones a dietitian made for them. */
export type ClientPlan = MealPlan & { fromDietitian?: boolean };

/** A plan in the dietitian's own library: hers to keep, change and send to clients as copies. */
export type LibraryPlan = MealPlan & {
  /** How many clients have a plan that was sent from this one. */
  sentToClients: number;
};

/** What a dietitian can add when a plan is made for one client. */
export type ClientPlanInput = MealPlanInput & {
  /** The client follows it from today. */
  activate?: boolean;
  /** Her words to go with it in the chat. */
  message?: string;
  /** The library plan it started from. */
  sourcePlanId?: string;
  /** Keep a copy in her plan library too. */
  saveToLibrary?: boolean;
};

// ── chat ──

export interface ChatMessage {
  id: string;
  senderId: string;
  isMine: boolean;
  body: string;
  /** One emoji the receiver put on the message, or null. */
  reaction: string | null;
  /** The earlier message this one answers, cut short. */
  replyTo?: { id: string; isMine: boolean; body: string } | null;
  /** Something sent along with the words: a meal plan the dietitian made for the client. */
  attachment?: { type: 'plan'; planId: string; name: string } | null;
  createdAt: string;
  /** When it reached the other person's phone (two grey ticks). Null: sent only (one tick). */
  deliveredAt: string | null;
  /** When the other person opened the conversation with it in (two blue ticks). */
  readAt: string | null;
}

export interface ChatThread {
  /** The person on the other end. */
  user: Person;
  /** What that person is to this user. */
  role: 'client' | 'dietitian';
  lastMessage: ChatMessage | null;
  /** Their messages this user has not read. */
  unread: number;
}

export interface ChatPage {
  user: Person;
  /** Oldest first. */
  messages: ChatMessage[];
  /** True when there are older messages than these. */
  hasMore: boolean;
}
