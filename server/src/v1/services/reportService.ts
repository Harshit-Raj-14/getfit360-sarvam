import { and, asc, eq, sql } from 'drizzle-orm';
import { db } from '../../db/client';
import { exerciseLogs, nutritionGoals, pushTokens, runs, userSettings } from '../../db/schema';
import { timeIn, todayIn } from '../../lib/dates';
import { caloriesOnTarget, proteinMet } from '../../lib/goalRules';
import { logger } from '../../lib/logger';
import { mailConfigured, sendMail } from '../../lib/mailer';
import { sendPush } from '../../lib/push';
import { summariseActivities, summariseRuns } from '../../lib/reportActivities';
import { renderReportEmail } from '../../lib/reportEmail';
import { renderReportFile, ReportFormat } from '../../lib/reportFiles';
import { buildInsights } from '../../lib/reportInsights';
import { ReportSnapshot } from '../../lib/reportSnapshot';
import { getDay } from './dashboardService';
import { skipsFood } from './fastService';
import { userTimezone } from './weightService';

/** Who the report is for: what it needs to speak to this person. */
async function reportReader(userId: string, date: string) {
  // One statement: the person, and the kind of goal that was in force on the day.
  const [person] = await db.execute<{ name: string | null; diet_preference: string | null; timezone: string | null; goal_type: GoalType | null }>(sql`
    select
      coalesce(p.first_name, p.username) as name,
      p.diet_preference,
      p.timezone,
      (
        select g.goal_type from public.nutrition_goals g
        where g.user_id = p.id and g.effective_from <= ${date} and (g.effective_to is null or g.effective_to >= ${date})
        order by g.effective_from desc
        limit 1
      ) as goal_type
    from public.profiles p
    where p.id = ${userId}`);
  return {
    firstName: person?.name?.trim().split(/\s+/)[0] || null,
    dietPreference: person?.diet_preference ?? null,
    today: todayIn(person?.timezone ?? 'UTC'),
    goalType: person?.goal_type ?? null,
  };
}

type GoalType = (typeof nutritionGoals.$inferSelect)['goalType'];

const MEAL_ORDER = ['breakfast', 'lunch', 'dinner', 'snack'] as const;

/** What the user did on a day: each activity added up, and the runs and walks tracked with the app. */
async function activityOn(userId: string, date: string) {
  // One statement: everything logged as burned that day, each with its run when it was tracked.
  const rows = await db
    .select({
      log: { id: exerciseLogs.id, activity: exerciseLogs.activity, durationMin: exerciseLogs.durationMin, caloriesKcal: exerciseLogs.caloriesKcal },
      run: {
        id: runs.id,
        exerciseLogId: runs.exerciseLogId,
        title: runs.title,
        distanceM: runs.distanceM,
        durationS: runs.durationS,
        caloriesKcal: runs.caloriesKcal,
        route: runs.route,
        steps: runs.steps,
        elevationGainM: runs.elevationGainM,
        maxSpeedKmh: runs.maxSpeedKmh,
        maxElevationM: runs.maxElevationM,
        startedAt: runs.startedAt,
      },
    })
    .from(exerciseLogs)
    .leftJoin(runs, and(eq(runs.exerciseLogId, exerciseLogs.id), eq(runs.userId, userId), eq(runs.logDate, date)))
    .where(and(eq(exerciseLogs.userId, userId), eq(exerciseLogs.logDate, date)))
    .orderBy(asc(exerciseLogs.loggedAt));

  const logs = rows.map(r => r.log);
  const tracked = rows
    .flatMap(r => (r.run ? [{ ...r.run, activity: r.log.activity }] : []))
    .sort((a, b) => a.startedAt.getTime() - b.startedAt.getTime())
    .map(({ startedAt, ...run }) => run);
  return { activities: summariseActivities(logs, tracked), runs: summariseRuns(tracked), ownRuns: summariseRuns(tracked, true) };
}

/**
 * The end-of-day summary: the same numbers feed the in-app screen, the email and the push.
 * `final` treats the day as finished even though it is still today (the evening report).
 * `snapshot` is the same day as the report template wants it.
 */
async function loadReport(userId: string, date?: string, final = false) {
  // The day is worked out first, from what is already known of the user, so that everything
  // the report needs can be asked for at once: four statements, sent together.
  const on = date ?? todayIn(await userTimezone(userId));
  const [day, reader, activity] = await Promise.all([getDay(userId, on), reportReader(userId, on), activityOn(userId, on)]);
  const { totals, targets } = day;
  // Burned calories are added back to the budget, so the day is judged on food minus exercise.
  const netKcal = totals.caloriesKcal - day.exercise.burnedKcal;

  // A day without food (a full or nirjala fast, nothing eaten) is not judged on calories or protein at all.
  const judged = targets && !(skipsFood(day.fast?.kind) && day.meals.length === 0);
  const caloriesMet = judged ? caloriesOnTarget(netKcal, targets.caloriesKcal) : null;
  const proteinOk = judged ? proteinMet(totals.proteinG, targets.proteinG) : null;
  const goalMet = caloriesMet === null ? null : caloriesMet && proteinOk === true;

  const insights = buildInsights({
    date: day.date,
    dayOver: final || day.date < reader.today,
    firstName: reader.firstName,
    goalType: reader.goalType,
    dietPreference: reader.dietPreference,
    mealsLogged: day.meals.length,
    totals,
    targets,
    byMealType: day.byMealType,
    water: day.water,
    exercise: day.exercise,
    activities: activity.activities,
    streak: day.streak,
    fast: day.fast,
  });

  const snapshot: ReportSnapshot = {
    date: day.date,
    firstName: reader.firstName,
    totals,
    targets,
    remaining: day.remaining,
    water: day.water,
    exercise: day.exercise,
    streak: day.streak,
    meals: MEAL_ORDER.map(mealType => {
      const meals = day.meals.filter(m => m.mealType === mealType);
      return {
        mealType,
        caloriesKcal: meals.reduce((sum, m) => sum + m.totals.caloriesKcal, 0),
        // A meal saved without its foods still has a title to show.
        foods: meals.flatMap(m => (m.items.length ? m.items.map(item => item.name) : m.title ? [m.title] : [])),
        logged: meals.length > 0,
      };
    })
      .filter(m => m.logged)
      .map(({ logged, ...meal }) => meal),
    activities: activity.activities,
    runs: activity.runs,
    insights,
  };

  const report = {
    date: day.date,
    headline: insights.headline,
    insights,
    goalMet,
    caloriesMet,
    proteinMet: proteinOk,
    mealsLogged: day.meals.length,
    // The day's meals come along, so the report's screen needs no second request for the day.
    meals: day.meals,
    longestStreak: day.longestStreak,
    totals,
    targets,
    remaining: day.remaining,
    macroSplit: day.macroSplit,
    byMealType: day.byMealType,
    water: day.water,
    exercise: day.exercise,
    activities: activity.activities,
    // With their ids: in the app a tracked run on the report opens the run itself.
    runs: activity.ownRuns,
    streak: day.streak,
  };
  return { report, snapshot, day };
}

/** The day as the diary shows it and its report, from one read of the day. */
export async function buildDayWithReport(userId: string, date?: string) {
  const { day, report } = await loadReport(userId, date);
  return { day, report };
}

export async function buildDailyReport(userId: string, date?: string, final = false) {
  return (await loadReport(userId, date, final)).report;
}

/** The day as report data: what is kept when a report is shared, and what the template draws. */
export async function buildReportSnapshot(userId: string, date?: string, final = false): Promise<ReportSnapshot> {
  return (await loadReport(userId, date, final)).snapshot;
}

/** The report as a picture or a PDF, drawn now from the day's data. Nothing is stored. */
export async function buildReportFile(userId: string, format: ReportFormat, date?: string) {
  return renderReportFile(await buildReportSnapshot(userId, date), format);
}

/** Where the user's report email goes, if they have an address. */
async function userEmail(userId: string): Promise<string | null> {
  const [row] = (await db.execute(sql`select u.email from public.users u where u.id = ${userId}`)) as unknown as Array<{ email: string | null }>;
  return row?.email ?? null;
}

/** Sends a day's report (today's by default) over the chosen channels and says what actually went out. */
export async function sendDailyReport(userId: string, channels: { email: boolean; push: boolean }, date?: string) {
  // This is the evening report: the day is judged as finished.
  const { report, snapshot } = await loadReport(userId, date, true);
  const sent = { email: false, push: 0 };

  if (channels.email && mailConfigured()) {
    const to = await userEmail(userId);
    if (to) {
      // The email itself looks like the report; the PDF attached is the copy to keep or send on.
      const pdf = await renderReportFile(snapshot, 'pdf');
      await sendMail({
        to,
        ...renderReportEmail(snapshot),
        attachments: [{ filename: pdf.filename, content: pdf.data, contentType: pdf.contentType }],
      });
      sent.email = true;
    }
  }

  if (channels.push) {
    const tokens = await db.select({ token: pushTokens.token }).from(pushTokens).where(eq(pushTokens.userId, userId));
    if (tokens.length > 0) {
      sent.push = await sendPush(
        tokens.map(t => t.token),
        {
          title: 'Your day on GetFit 360 📊',
          body: `${Math.round(report.totals.caloriesKcal)} kcal, ${Math.round(report.totals.proteinG)} g protein. ${report.headline} See your report 👉`,
          data: { type: 'daily_report', date: report.date },
          // The app's report channel and its "See report" / "Edit settings" buttons.
          channelId: 'reports',
          categoryId: 'report-actions',
        },
      );
    }
  }

  return { report, sent };
}

/**
 * Emails the report to every user whose chosen local time has passed and who has
 * not had today's report yet. Safe to run often and from several instances: each
 * user's day is claimed in the database before anything is sent.
 *
 * Only the email goes from here. The phone shows its own end-of-day notification at the
 * report time (frontend lib/reminders.ts), which works without push being set up, so a
 * push from here would only double it. "Send me a test" still pushes.
 */
export async function runDueDailyReports(now: Date = new Date()) {
  const candidates = (await db.execute(
    sql`select s.user_id, s.daily_report_time, s.last_daily_report_date, p.timezone
        from public.user_settings s
        join public.profiles p on p.id = s.user_id
        where s.daily_report_email and p.status = 'active'`,
  )) as unknown as Array<{
    user_id: string;
    daily_report_time: string;
    last_daily_report_date: string | null;
    timezone: string;
  }>;

  let sentCount = 0;
  let failed = 0;

  for (const user of candidates) {
    const localDate = todayIn(user.timezone, now);
    if (user.last_daily_report_date === localDate) continue;
    if (timeIn(user.timezone, now) < user.daily_report_time.slice(0, 5)) continue;

    const claimed = await db
      .update(userSettings)
      .set({ lastDailyReportDate: localDate })
      .where(and(eq(userSettings.userId, user.user_id), sql`${userSettings.lastDailyReportDate} is distinct from ${localDate}`))
      .returning({ userId: userSettings.userId });
    if (claimed.length === 0) continue;

    try {
      await sendDailyReport(user.user_id, { email: true, push: false }, localDate);
      sentCount += 1;
    } catch (err) {
      failed += 1;
      logger.error({ err, userId: user.user_id }, 'Daily report failed');
    }
  }

  return { candidates: candidates.length, sent: sentCount, failed };
}
