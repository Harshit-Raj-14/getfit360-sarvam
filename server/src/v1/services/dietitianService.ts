import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { accountStateFrom } from '../../auth/services/accountService';
import type { RequestMeta } from '../../auth/services/authEvents';
import { redeemClientOtp, sendClientOtp } from '../../auth/services/otpService';
import { userForVerifiedEmail } from '../../auth/services/userService';
import { db } from '../../db/client';
import { dietitianClients, dietitians, mealPlans, profiles, userSettings, users } from '../../db/schema';
import { displayName } from '../../lib/community';
import { addDays, todayIn } from '../../lib/dates';
import { AppError } from '../../lib/errors';
import { visibleFoodIds } from './foodService';
import { getCurrentGoal, GoalInput, setGoal } from './goalService';
import { sendMessage } from './chatService';
import {
  activatePlan,
  createPlan,
  deactivatePlan,
  deletePlan,
  getPlan,
  listLibraryPlans,
  listPlans,
  planAdherence,
  PlanInput,
  PlanItemInput,
  updatePlan,
} from './mealPlanService';
import { completeOnboarding, OnboardingInput } from './profileService';
import { getProgress } from './progressService';
import { buildDayWithReport } from './reportService';
import { notify, toPerson } from './shareService';
import { listWeights } from './weightService';

// Dietitians. A dietitian is an ordinary account whose email the team has put on the
// dietitians list (npm run dietitian -- add <email>). She adds a client by email: a one-time
// code goes to that address, the client reads it out to her, and entering it makes the
// account (if the email has none) and links it to her. The code is the client's agreement,
// so from then on she can read the client's diary live, answer the first-run questions for
// them, set their goal, make their meal plans and write to them (chatService.ts), until
// either of them ends it.

/** What a new user's water goal is until they have a settings row (the column's default). */
const DEFAULT_WATER_GOAL_ML = 2500;
const OVERVIEW_PROGRESS_DAYS = 30;
/** A plan can be sent to this many clients in one go. */
export const MAX_CLIENTS_A_SEND = 50;

const round1 = (n: number) => Math.round(n * 10) / 10;

export async function isDietitian(userId: string): Promise<boolean> {
  const [row] = await db
    .select({ email: dietitians.email })
    .from(users)
    .innerJoin(dietitians, eq(dietitians.email, sql`lower(${users.email})`))
    .where(eq(users.id, userId))
    .limit(1);
  return !!row;
}

const notADietitian = () => new AppError(403, 'NOT_A_DIETITIAN', 'Only a dietitian can do this');
const notAClient = () => new AppError(404, 'NOT_FOUND', 'Client not found');

export async function assertDietitian(userId: string) {
  if (!(await isDietitian(userId))) throw notADietitian();
}

/**
 * Lets a dietitian through to one of her clients, in one statement: 403 unless she is a
 * dietitian, 404 unless that user is her client. Says what the caller usually needs next
 * about the client, and keeps the client's timezone on hand for the functions that work out
 * the client's "today".
 */
export async function assertClient(dietitianId: string, clientId: string) {
  const [found] = await db.execute<{
    is_dietitian: boolean;
    client: { status: 'active' | 'suspended'; suspendedBy: 'user' | 'admin' | null; onboardingCompletedAt: string | null; timezone: string } | null;
  }>(sql`
    select
      exists (
        select 1 from users u inner join dietitians d on d.email = lower(u.email) where u.id = ${dietitianId}
      ) as is_dietitian,
      (
        select row_to_json(c) from (
          select p.status, p.suspended_by as "suspendedBy", p.onboarding_completed_at as "onboardingCompletedAt", p.timezone
          from dietitian_clients dc
          inner join profiles p on p.id = dc.client_id
          where dc.dietitian_id = ${dietitianId} and dc.client_id = ${clientId} and dc.status = 'active'
        ) c
      ) as client`);
  if (!found?.is_dietitian) throw notADietitian();
  const { client } = found;
  if (!client) throw notAClient();
  accountStateFrom(clientId, { ...client, onboardingCompletedAt: client.onboardingCompletedAt ? new Date(client.onboardingCompletedAt) : null });
  return { timezone: client.timezone, today: todayIn(client.timezone), onboarded: client.onboardingCompletedAt !== null };
}

// ── what any user sees: their own dietitians ──

/** Whether this account may use dietitian mode, and the dietitians this user is a client of. */
export async function dietitianMe(userId: string) {
  const [dietitian, links] = await Promise.all([
    isDietitian(userId),
    db
      .select({
        id: profiles.id,
        username: profiles.username,
        firstName: profiles.firstName,
        acceptedAt: dietitianClients.acceptedAt,
        createdAt: dietitianClients.createdAt,
      })
      .from(dietitianClients)
      .innerJoin(profiles, eq(profiles.id, dietitianClients.dietitianId))
      .where(and(eq(dietitianClients.clientId, userId), eq(dietitianClients.status, 'active')))
      .orderBy(asc(dietitianClients.createdAt)),
  ]);
  return { isDietitian: dietitian, dietitians: links.map(row => ({ user: toPerson(row), since: row.acceptedAt ?? row.createdAt })) };
}

/** A client leaves a dietitian: she can no longer see their diary or write to them. Their messages are kept. */
export async function leaveDietitian(clientId: string, dietitianId: string) {
  await db.delete(dietitianClients).where(and(eq(dietitianClients.dietitianId, dietitianId), eq(dietitianClients.clientId, clientId)));
  return dietitianMe(clientId);
}

// ── a dietitian's clients ──

interface ClientFacts {
  id: string;
  caloriesKcal: number;
  proteinG: number;
  mealsLogged: number;
  waterMl: number;
  targetKcal: number | null;
  lastLoggedOn: string | null;
  streak: number;
  unreadMessages: number;
  daysLoggedThisWeek: number;
  plan: { id: string; name: string } | null;
}

/**
 * A dietitian's clients (or one of them) as her list shows them, with the profile details
 * the client's page also shows. Two statements however many clients there are: who they are
 * and their time zones, then each one's numbers for their own "today".
 */
async function loadClients(dietitianId: string, onlyClientId?: string) {
  const people = await db
    .select({
      id: profiles.id,
      username: profiles.username,
      firstName: profiles.firstName,
      lastName: profiles.lastName,
      email: users.email,
      timezone: profiles.timezone,
      onboardingCompletedAt: profiles.onboardingCompletedAt,
      dateOfBirth: profiles.dateOfBirth,
      sex: profiles.sex,
      heightCm: profiles.heightCm,
      activityLevel: profiles.activityLevel,
      dietPreference: profiles.dietPreference,
      allergies: profiles.allergies,
      healthConditions: profiles.healthConditions,
      unitSystem: profiles.unitSystem,
      waterGoalMl: userSettings.waterGoalMl,
      acceptedAt: dietitianClients.acceptedAt,
      createdAt: dietitianClients.createdAt,
      notes: dietitianClients.notes,
    })
    .from(dietitianClients)
    .innerJoin(profiles, eq(profiles.id, dietitianClients.clientId))
    .innerJoin(users, eq(users.id, profiles.id))
    .leftJoin(userSettings, eq(userSettings.userId, profiles.id))
    .where(
      and(
        eq(dietitianClients.dietitianId, dietitianId),
        eq(dietitianClients.status, 'active'),
        onlyClientId ? eq(dietitianClients.clientId, onlyClientId) : undefined,
      ),
    );
  if (people.length === 0) return [];

  // "Today" is each client's own: a client in another time zone may be on another day.
  const todays = new Map(people.map(p => [p.id, todayIn(p.timezone)]));
  const each = sql.join(
    people.map(p => sql`(${p.id}::uuid, ${todays.get(p.id)!}::date)`),
    sql`, `,
  );
  const facts = await db.execute<ClientFacts & Record<string, unknown>>(sql`
    select
      c.id::text as id,
      eaten.kcal::float8 as "caloriesKcal",
      eaten.protein::float8 as "proteinG",
      eaten.meals::int as "mealsLogged",
      (
        select coalesce(sum(w.amount_ml), 0)::int from water_logs w where w.user_id = c.id and w.log_date = c.today
      ) as "waterMl",
      (
        select g.calories_kcal::float8 from nutrition_goals g
        where g.user_id = c.id and g.effective_from <= c.today and (g.effective_to is null or g.effective_to >= c.today)
        order by g.effective_from desc
        limit 1
      ) as "targetKcal",
      logged.last_logged_on::text as "lastLoggedOn",
      logged.streak,
      (
        select count(*)::int from chat_messages m
        where m.sender_id = c.id and m.read_at is null
          and ((m.dietitian_id = ${dietitianId} and m.client_id = c.id) or (m.dietitian_id = c.id and m.client_id = ${dietitianId}))
      ) as "unreadMessages",
      (
        select count(*)::int from (
          select ml.log_date from meal_logs ml where ml.user_id = c.id and ml.log_date between c.today - 6 and c.today
          union
          select f.fast_date from fasts f where f.user_id = c.id and f.fast_date between c.today - 6 and c.today
        ) week
      ) as "daysLoggedThisWeek",
      (
        select json_build_object('id', mp.id, 'name', mp.name)
        from user_meal_plans ump inner join meal_plans mp on mp.id = ump.meal_plan_id
        where ump.user_id = c.id and ump.is_active
        limit 1
      ) as plan
    from (values ${each}) as c(id, today)
    cross join lateral (
      select
        coalesce(sum(i.calories_kcal), 0) as kcal,
        coalesce(sum(i.protein_g), 0) as protein,
        count(distinct ml.id) as meals
      from meal_logs ml
      left join meal_log_items i on i.meal_log_id = ml.id
      where ml.user_id = c.id and ml.log_date = c.today
    ) eaten
    cross join lateral (
      -- The streak, as the client's own dashboard counts it: the days in a row with a meal,
      -- ending today, or yesterday while today has nothing yet. Numbering the logged days
      -- from the newest, a day belongs to that run while it is exactly that many days back.
      select
        max(d.log_date) as last_logged_on,
        (count(*) filter (where d.newest >= c.today - 1 and d.log_date = d.newest - (d.nth - 1)::int))::int as streak
      from (
        select
          days.log_date,
          max(days.log_date) over () as newest,
          row_number() over (order by days.log_date desc) as nth
        from (
          -- A fast counts as a logged day, as in the client's own streak.
          select ml.log_date from meal_logs ml where ml.user_id = c.id and ml.log_date <= c.today
          union
          select f.fast_date from fasts f where f.user_id = c.id and f.fast_date <= c.today
        ) days
      ) d
    ) logged`);
  const factsOf = new Map(facts.map(f => [f.id, f]));

  return people
    .map(p => {
      const f = factsOf.get(p.id);
      const name = displayName(p.username, p.firstName);
      return {
        summary: {
          user: { id: p.id, username: p.username, name, email: p.email, firstName: p.firstName, lastName: p.lastName },
          onboarded: p.onboardingCompletedAt !== null,
          since: p.acceptedAt ?? p.createdAt,
          lastLoggedOn: f?.lastLoggedOn ?? null,
          today: {
            date: todays.get(p.id)!,
            caloriesKcal: round1(f?.caloriesKcal ?? 0),
            targetKcal: f?.targetKcal ?? null,
            proteinG: round1(f?.proteinG ?? 0),
            mealsLogged: f?.mealsLogged ?? 0,
            waterMl: f?.waterMl ?? 0,
            waterGoalMl: p.waterGoalMl ?? DEFAULT_WATER_GOAL_ML,
          },
          streak: f?.streak ?? 0,
          // Of the last seven days, today included.
          daysLoggedThisWeek: f?.daysLoggedThisWeek ?? 0,
          // The plan they follow now, whoever made it.
          plan: f?.plan ?? null,
          unreadMessages: f?.unreadMessages ?? 0,
          notes: p.notes,
        },
        profile: {
          dateOfBirth: p.dateOfBirth,
          sex: p.sex,
          heightCm: p.heightCm,
          activityLevel: p.activityLevel,
          dietPreference: p.dietPreference,
          // What a dietitian must plan around: the food allergies and health levels the client gave.
          allergies: p.allergies,
          healthConditions: p.healthConditions,
          unitSystem: p.unitSystem,
        },
      };
    })
    .sort((a, b) => a.summary.user.name.localeCompare(b.summary.user.name, undefined, { sensitivity: 'base' }));
}

export async function listClients(dietitianId: string) {
  return (await loadClients(dietitianId)).map(c => c.summary);
}

/** One client as the list shows them. */
export async function clientSummary(dietitianId: string, clientId: string) {
  const [client] = await loadClients(dietitianId, clientId);
  if (!client) throw notAClient();
  return client.summary;
}

/** Everything on a client's page that is not a single day. `today` is the client's own. */
export async function clientOverview(dietitianId: string, clientId: string, today: string) {
  const [[client], goal, weights, progress, adherence] = await Promise.all([
    loadClients(dietitianId, clientId),
    getCurrentGoal(clientId),
    listWeights(clientId, { to: today }),
    getProgress(clientId, { from: addDays(today, -(OVERVIEW_PROGRESS_DAYS - 1)), to: today }),
    planAdherence(clientId, today),
  ]);
  if (!client) throw notAClient();
  return { client: client.summary, profile: client.profile, goal, weights, progress, adherence };
}

/** The dietitian lets a client go. Their messages are kept, and are there again if they are ever re-linked. */
export async function removeClient(dietitianId: string, clientId: string) {
  await db.delete(dietitianClients).where(and(eq(dietitianClients.dietitianId, dietitianId), eq(dietitianClients.clientId, clientId)));
  return { id: clientId };
}

export async function saveNotes(dietitianId: string, clientId: string, notes: string | null) {
  await db
    .update(dietitianClients)
    .set({ notes })
    .where(and(eq(dietitianClients.dietitianId, dietitianId), eq(dietitianClients.clientId, clientId)));
  return clientSummary(dietitianId, clientId);
}

// ── adding a client ──

/**
 * What has to be true before a code is sent, and again before one is accepted: the caller is
 * a dietitian, and the email is not her own and not a client of hers already. One statement.
 */
async function checkNewClient(dietitianId: string, email: string) {
  const [found] = await db.execute<{
    my_email: string | null;
    is_dietitian: boolean;
    listed_name: string | null;
    first_name: string | null;
    last_name: string | null;
    my_username: string | null;
    account_id: string | null;
    already_client: boolean;
  }>(sql`
    select
      me.email as my_email,
      (d.email is not null) as is_dietitian,
      d.name as listed_name,
      p.first_name,
      p.last_name,
      p.username as my_username,
      other.id::text as account_id,
      exists (
        select 1 from dietitian_clients dc where dc.dietitian_id = me.id and dc.client_id = other.id and dc.status = 'active'
      ) as already_client
    from users me
    inner join profiles p on p.id = me.id
    left join dietitians d on d.email = lower(me.email)
    left join users other on other.email = ${email}
    where me.id = ${dietitianId}`);
  if (!found?.is_dietitian) throw notADietitian();
  if (found.my_email?.toLowerCase() === email) throw new AppError(400, 'OWN_EMAIL', 'That is your own email address. Enter your client’s');
  if (found.already_client) throw new AppError(409, 'ALREADY_CLIENT', 'This person is already your client');

  const existingAccount = found.account_id !== null;

  // The name the email gives: the one the team listed her under, else her own name.
  const ownName = [found.first_name, found.last_name].filter(Boolean).join(' ');
  const askedBy = found.listed_name?.trim() || ownName || found.my_username || 'Your dietitian';
  return { existingAccount, askedBy };
}

/** Sends the code to the person's email. Nothing is created or linked until it is entered. */
export async function inviteClient(dietitianId: string, input: { email: string }, meta: RequestMeta) {
  const { existingAccount, askedBy } = await checkNewClient(dietitianId, input.email);
  const { resendAfterSec } = await sendClientOtp(dietitianId, input.email, askedBy, meta);
  return { email: input.email, existingAccount, resendAfterSec };
}

/**
 * The code the client read out. Right: the account is made (or found) and becomes this
 * dietitian's client at once, since giving the code was the client's agreement.
 */
export async function verifyClient(dietitianId: string, input: { email: string; code: string }, meta: RequestMeta) {
  // Checked again before the code is spent: she may have added them another way in the meantime.
  await checkNewClient(dietitianId, input.email);
  await redeemClientOtp(dietitianId, input.email, input.code, meta);

  const { user, created } = await userForVerifiedEmail(input.email);
  const now = new Date();
  await db
    .insert(dietitianClients)
    .values({ dietitianId, clientId: user.id, status: 'active', acceptedAt: now })
    .onConflictDoUpdate({ target: [dietitianClients.dietitianId, dietitianClients.clientId], set: { status: 'active', acceptedAt: now } });
  return { client: await clientSummary(dietitianId, user.id), created };
}

// ── working on a client's account ──

/** Answers the first-run questions for a client who has not: they then land on their home page when they sign in. */
export async function onboardClient(dietitianId: string, clientId: string, input: Omit<OnboardingInput, 'username'>) {
  await completeOnboarding(clientId, input);
  return clientSummary(dietitianId, clientId);
}

/** A client's day as they see it in their diary, read now, with the day's report. */
export function clientDay(clientId: string, date: string) {
  return buildDayWithReport(clientId, date);
}

export function clientProgress(clientId: string, range: { from?: string; to?: string }) {
  return getProgress(clientId, range);
}

export async function setClientGoal(dietitianId: string, clientId: string, input: GoalInput) {
  const goal = await setGoal(clientId, input);
  await notify(clientId, {
    title: 'Your dietitian updated your goal',
    body: `Your daily target is now ${goal.caloriesKcal} kcal and ${Math.round(goal.proteinG)} g of protein.`,
    data: { type: 'dietitian_goal', dietitianId },
  });
  return goal;
}

/**
 * A plan's items as they can be saved for the client. The dietitian picks foods from what
 * she can see, which includes foods she added herself; the client cannot see those, so such
 * an item keeps its name and nutrients (they are a copy anyway) and loses the link to the food.
 */
async function itemsFor<T extends PlanItemInput>(clientId: string, items: T[]): Promise<T[]> {
  const visible = await visibleFoodIds(clientId, items.map(i => i.foodId).filter((v): v is string => !!v));
  return items.map(item => (item.foodId && !visible.has(item.foodId) ? { ...item, foodId: null } : item));
}

export function clientPlans(clientId: string) {
  return listPlans(clientId);
}

export function clientPlan(clientId: string, planId: string) {
  return getPlan(clientId, planId);
}

interface SendPlanOptions {
  /** The client follows it from today. */
  activate?: boolean;
  /** Her words to go with it in the chat. Without any, the chat just says a plan was sent. */
  message?: string | null;
  /** The plan of her library this is a copy of (changed for this client or not). */
  sourcePlanId?: string | null;
  /** Also keep it in her plan library, to send to other clients. */
  saveToLibrary?: boolean;
}

/**
 * Makes a plan for the client. It is theirs: it shows in their own Meal plans, marked as from
 * their dietitian, and it arrives in their chat with her as a card that opens it.
 */
export async function createClientPlan(dietitianId: string, clientId: string, input: PlanInput & SendPlanOptions) {
  const { activate, message, sourcePlanId, saveToLibrary, ...plan } = input;
  // Only a plan of her own library counts as where this one came from.
  const source = sourcePlanId ? await getPlan(dietitianId, sourcePlanId, db, true).catch(() => null) : null;
  const created = await createPlan(clientId, { ...plan, items: await itemsFor(clientId, plan.items) }, { createdBy: dietitianId, sourcePlanId: source?.id ?? null });
  const [saved] = await Promise.all([
    activate ? activatePlan(clientId, created.id) : created,
    saveToLibrary && !source ? createPlan(dietitianId, plan, { library: true }) : null,
  ]);
  await Promise.all([
    // The chat gets the card without a notification of its own: the one below opens the plan.
    sendMessage(dietitianId, clientId, message?.trim() || `I made you a meal plan: ${saved.name}`, {
      attachment: { type: 'plan', planId: saved.id, name: saved.name },
      silent: true,
    }),
    notify(clientId, {
      title: 'Your dietitian sent you a meal plan',
      body: activate ? `"${saved.name}" is now the plan you follow.` : `"${saved.name}" is in your meal plans.`,
      data: { type: 'dietitian_plan', planId: saved.id, dietitianId },
    }),
  ]);
  return saved;
}

export async function updateClientPlan(clientId: string, planId: string, update: Partial<PlanInput>) {
  return updatePlan(clientId, planId, update.items ? { ...update, items: await itemsFor(clientId, update.items) } : update);
}

export async function deleteClientPlan(clientId: string, planId: string) {
  await deletePlan(clientId, planId);
  return { id: planId };
}

/** "Use this plan": the client follows it from today. Answers the client's list of plans. */
export async function activateClientPlan(clientId: string, planId: string) {
  await activatePlan(clientId, planId);
  return listPlans(clientId);
}

export async function deactivateClientPlan(clientId: string) {
  await deactivatePlan(clientId);
  return listPlans(clientId);
}

// ── her plan library ──

/** How many clients have a plan sent from each of these library plans. */
async function sentCounts(planIds: string[]) {
  if (planIds.length === 0) return new Map<string, number>();
  const rows = await db
    .select({ id: mealPlans.sourcePlanId, clients: sql<number>`count(distinct ${mealPlans.ownerUserId})::int` })
    .from(mealPlans)
    .where(inArray(mealPlans.sourcePlanId, planIds))
    .groupBy(mealPlans.sourcePlanId);
  return new Map(rows.map(r => [r.id!, r.clients]));
}

/** The plans she keeps to send to clients, each with how many clients have it. */
export async function listLibrary(dietitianId: string) {
  const plans = await listLibraryPlans(dietitianId);
  const sent = await sentCounts(plans.map(p => p.id));
  return plans.map(plan => ({ ...plan, sentToClients: sent.get(plan.id) ?? 0 }));
}

export async function libraryPlan(dietitianId: string, planId: string) {
  const [plan, sent] = await Promise.all([getPlan(dietitianId, planId, db, true), sentCounts([planId])]);
  return { ...plan, sentToClients: sent.get(planId) ?? 0 };
}

export async function createLibraryPlan(dietitianId: string, input: PlanInput) {
  return { ...(await createPlan(dietitianId, input, { library: true })), sentToClients: 0 };
}

/** Changes the plan in her library. The copies clients already have stay as they were sent. */
export async function updateLibraryPlan(dietitianId: string, planId: string, update: Partial<PlanInput>) {
  await updatePlan(dietitianId, planId, update, true);
  return libraryPlan(dietitianId, planId);
}

export async function deleteLibraryPlan(dietitianId: string, planId: string) {
  await deletePlan(dietitianId, planId, true);
  return { id: planId };
}

/**
 * Sends a plan of her library, as it is, to one or more of her clients: each gets their own
 * copy. Answers who it went to. A plan changed for one person is sent with createClientPlan.
 */
export async function sendLibraryPlan(dietitianId: string, planId: string, input: { clientIds: string[]; activate?: boolean; message?: string | null }) {
  const clientIds = [...new Set(input.clientIds)];
  const [plan, links] = await Promise.all([
    getPlan(dietitianId, planId, db, true),
    db
      .select({ clientId: dietitianClients.clientId })
      .from(dietitianClients)
      .where(and(eq(dietitianClients.dietitianId, dietitianId), eq(dietitianClients.status, 'active'), inArray(dietitianClients.clientId, clientIds))),
  ]);
  if (links.length !== clientIds.length) throw notAClient();

  const copy: PlanInput = { name: plan.name, description: plan.description, durationDays: plan.durationDays, items: plan.items };
  // One client at a time: each send writes a plan, a message and a notification.
  const sent: { clientId: string; planId: string }[] = [];
  for (const clientId of clientIds) {
    const saved = await createClientPlan(dietitianId, clientId, { ...copy, activate: input.activate, message: input.message, sourcePlanId: plan.id });
    sent.push({ clientId, planId: saved.id });
  }
  return { sent };
}

// ── the dietitians list, kept by the team ──

export async function listDietitians() {
  return db.select().from(dietitians).orderBy(asc(dietitians.email));
}

export async function setDietitian(email: string, on: boolean, name?: string | null) {
  const key = email.trim().toLowerCase();
  if (on) await db.insert(dietitians).values({ email: key, name: name?.trim() || null }).onConflictDoUpdate({ target: dietitians.email, set: { name: name?.trim() || null } });
  else await db.delete(dietitians).where(eq(dietitians.email, key));
  return listDietitians();
}
