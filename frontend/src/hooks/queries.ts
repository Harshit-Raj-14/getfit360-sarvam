import { type InfiniteData, type QueryClient, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { api } from '@/api/client';
import { ApiError } from '@/api/errors';
import { homeOnItsWay } from '@/api/home';
import type {
  AllTrends,
  Analysis,
  AnalyzeInput,
  CategoryCount,
  CommunityComment,
  CommunityFeed,
  CommunityPost,
  PostLike,
  CommunityPostInput,
  DailyPicks,
  DailyReport,
  DayDashboard,
  ExerciseDay,
  ExerciseInput,
  Fast,
  FastKind,
  Features,
  Food,
  FoodInput,
  FoodRatingPage,
  FoodRatings,
  Goal,
  GoalInput,
  GoalProgress,
  Home,
  IdeaDiet,
  CoachAnswer,
  Meal,
  MealInput,
  MealItem,
  MealPlan,
  MealPlanInput,
  MealType,
  Metric,
  Nutrients,
  OnboardingInput,
  Person,
  PlanToday,
  PrivacyPolicy,
  Terms,
  ProductCategory,
  Profile,
  Recommendations,
  Run,
  Settings,
  ShareDirection,
  SharedReport,
  ShareList,
  SharePeople,
  ShareSummary,
  Transcript,
  TrendRange,
  Trends,
  UsernameCheck,
  WaterDay,
  WeightLog,
} from '@/api/types';
import { coachVoice } from '@/lib/coachVoice';
import { addDays, today } from '@/lib/dates';
import { DEFAULT_WEIGHT_KG } from '@/lib/exercise';
import { pendingId } from '@/lib/offline';
import { celebrate } from '@/lib/celebrate';
import { newRunId } from '@/lib/runs';
import { loadGulp, playGulpIfQuiet } from '@/lib/sounds';

// One hook per endpoint. Screens never call the API client directly.

const MINUTE = 60_000;

/**
 * How long an answer is shown without asking the server again. Nearly everything here only
 * changes when the user changes it on this phone, and each of those changes refreshes what it
 * touches (see the mutations below), so there is no need to ask again each time a screen
 * opens. A stale answer is refreshed when its screen is next opened, when its tab is come
 * back to, when the app returns to the front, and on pull to refresh.
 */
const FRESH = {
  /** What moves through the day: the day's numbers, water, activity, the plan's meals. */
  today: 5 * MINUTE,
  /** A day that is over changes only when one of its meals is edited. */
  pastDay: 60 * MINUTE,
  /** Charts over many days. */
  trends: 10 * MINUTE,
  /** The user's own lists: recent and favourite meals and foods, plans. */
  ownLists: 30 * MINUTE,
  /** Changed only on its own screen: goals, settings, weights. */
  ownSettings: 60 * MINUTE,
  /** Searching the shared food list. */
  search: 5 * MINUTE,
  /** The shared list as the team rates it. */
  ratings: 10 * MINUTE,
  /** Set by the team now and then: shelves, ideas, what the server offers. */
  catalogue: 60 * MINUTE,
  /** Set by the team for the day: picks, and which parts of the app are on. */
  team: 30 * MINUTE,
  /** Other people's posts. */
  feed: MINUTE,
};

// ── the opening answer ──

/**
 * For what the app asks for as it opens: while the one request for all of it (GET /home) is
 * on its way, the part is taken from its answer; otherwise, and when that answer does not
 * have the part, it is asked for by itself. It is not waited for longer than HOME_WAIT_MS:
 * a slow answer must not leave the screens that wait on it loading for ever.
 */
function fromHome<T>(part: (home: Home) => T | null | undefined, ask: () => Promise<T>): () => Promise<T> {
  return async () => {
    const coming = homeOnItsWay();
    let gaveUp: ReturnType<typeof setTimeout> | undefined;
    const home = coming
      ? await Promise.race([coming, new Promise<null>(resolve => (gaveUp = setTimeout(() => resolve(null), HOME_WAIT_MS)))])
      : null;
    clearTimeout(gaveUp);
    return (home && part(home)) ?? ask();
  };
}

/** The longest a screen waits for the opening answer before asking for its own part. */
const HOME_WAIT_MS = 10_000;

/** Files each part of the opening answer under the name its own hook uses. */
export function keepHome(qc: QueryClient, home: Home) {
  const keep = (key: unknown[], part: unknown) => {
    if (part !== null && part !== undefined) qc.setQueryData(key, part);
  };
  keep(['dashboard', 'day', home.date], home.day);
  keep(['water', home.date], home.water);
  keep(['settings'], home.settings);
  keep(['plans', 'today', home.date], home.planToday);
  keep(['foods', 'picks', home.date], home.picks);
  keep(['features'], home.features);
  keep(LATEST_WEIGHT, home.latestWeightKg);
  qc.setQueryData(['ai', 'status'], { available: home.aiAvailable });
  qc.setQueryData<MapStatus>(['runs', 'map', 'status'], mapStatusOf(home));
}

const LATEST_WEIGHT = ['latestWeight'];

// ── after a change ──
//
// A change is told to the server, and what it altered here is brought up to date in one of
// three ways, the cheapest that is right:
// - the server's answer already says what the new state is: it is put in place, no request;
// - it is on screen and cannot be worked out: it is asked for again now;
// - it is on a screen that is not being looked at: it is marked as out of date, and asked
//   for when that screen is next opened or come back to (see useRefreshOnFocus).

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Marks answers as out of date without asking again now. */
const staleLater = (qc: QueryClient, queryKey: unknown[]) => qc.invalidateQueries({ queryKey, refetchType: 'none' });

/** Changes the day kept for a date, when it is kept. */
const patchDay = (qc: QueryClient, date: string, change: (day: DayDashboard) => DayDashboard) =>
  qc.setQueryData<DayDashboard>(['dashboard', 'day', date], day => (day ? change(day) : day));

/**
 * After a meal was added, changed or removed on these days. The days themselves are asked
 * for again, and today too, which carries the streak; everything else a meal reaches (the
 * charts, the report, the calendars, the recent lists) waits until it is looked at.
 */
function useMealChanged() {
  const qc = useQueryClient();
  return (days: (string | undefined)[], opts: { planned?: boolean } = {}) => {
    staleLater(qc, ['dashboard']);
    staleLater(qc, ['meals']);
    staleLater(qc, ['foods', 'recent']);
    staleLater(qc, ['goals', 'progress']);
    for (const date of new Set([...days.filter((d): d is string => !!d), today()])) {
      qc.invalidateQueries({ queryKey: ['dashboard', 'day', date] });
    }
    // Only a meal that came from the plan changes what the plan still has to offer.
    if (opts.planned) qc.invalidateQueries({ queryKey: ['plans', 'today'] });
  };
}

/** The days kept on this phone that hold a meal. */
function daysWithMeal(qc: QueryClient, mealId: string): string[] {
  return qc
    .getQueriesData<DayDashboard>({ queryKey: ['dashboard', 'day'] })
    .filter(([, day]) => day?.meals?.some(m => m.id === mealId))
    .map(([key]) => String(key[2]));
}

/**
 * After what was burned on a day changed: the server's answer is the day's new activity, so
 * the day's numbers are put right from it. Calories burned are added back to what is left.
 */
function keepExerciseDay(qc: QueryClient, day: ExerciseDay) {
  qc.setQueryData(['exercise', day.date], day);
  patchDay(qc, day.date, d => ({
    ...d,
    exercise: { burnedKcal: day.burnedKcal, minutes: day.minutes, steps: day.steps },
    // The same sum the server does: the target less what was eaten, then what was burned.
    remaining:
      d.remaining && d.targets ? { ...d.remaining, caloriesKcal: round1(round1(d.targets.caloriesKcal - d.totals.caloriesKcal) + day.burnedKcal) } : d.remaining,
  }));
  // Whether the day's goal was met, and the report's words about it.
  staleLater(qc, ['goals', 'progress']);
  staleLater(qc, ['dashboard', 'report']);
}

// ── foods kept on this phone ──
// A food is kept in several answers at once (a search, the recent list, the ratings, its own
// page), in a few shapes. These find it, and change it, wherever it is.

const isFood = (x: unknown): x is Food => !!x && typeof x === 'object' && typeof (x as Food).id === 'string' && 'caloriesKcal' in x && 'servingUnit' in x;

/** The same answer with `fix` applied to every food in it. */
function mapFoods(data: unknown, fix: (food: Food) => Food): unknown {
  if (Array.isArray(data)) return data.map(x => (isFood(x) ? fix(x) : x));
  if (!data || typeof data !== 'object') return data;
  if (isFood(data)) return fix(data);
  const d = data as Record<string, unknown>;
  const out: Record<string, unknown> = { ...d };
  // A list a page at a time (the ratings).
  if (Array.isArray(d.pages)) out.pages = d.pages.map(page => mapFoods(page, fix));
  if (Array.isArray(d.foods)) out.foods = mapFoods(d.foods, fix);
  // A rating page: the food and what to have instead.
  if (isFood(d.food)) out.food = fix(d.food);
  if (Array.isArray(d.alternatives)) out.alternatives = mapFoods(d.alternatives, fix);
  // The picks of the day.
  for (const pick of ['meal', 'product']) {
    const p = d[pick] as { food?: unknown } | null | undefined;
    if (p && isFood(p.food)) out[pick] = { ...p, food: fix(p.food) };
  }
  return out;
}

/** Changes one food wherever it is kept. */
function patchFood(qc: QueryClient, id: string, change: (food: Food) => Food) {
  qc.setQueriesData<unknown>({ queryKey: ['foods'] }, (data: unknown) => mapFoods(data, food => (food.id === id ? change(food) : food)));
}

// Lists whose foods are whole and the user's own view of them (their favourite mark included).
const WHOLE_FOOD_LISTS = new Set(['search', 'recent', 'favorites', 'ratings']);

/** A food as last seen in one of the lists, with when that was. */
function foodFromLists(qc: QueryClient, id: string): { food: Food; at: number } | undefined {
  for (const query of qc.getQueryCache().findAll({ queryKey: ['foods'] })) {
    if (!WHOLE_FOOD_LISTS.has(String(query.queryKey[1])) || query.state.data === undefined) continue;
    let found: Food | undefined;
    mapFoods(query.state.data, food => {
      if (food.id === id) found = food;
      return food;
    });
    if (found) return { food: found, at: query.state.dataUpdatedAt };
  }
  return undefined;
}

// ── dashboard ──

/** `standIn` is shown while the day's own answer is not here yet (see lib/lastDay.ts). */
export const useDay = (date: string, enabled = true, standIn?: DayDashboard | null) =>
  useQuery({
    enabled,
    placeholderData: standIn ?? undefined,
    queryKey: ['dashboard', 'day', date],
    queryFn:
      date === today()
        ? fromHome(
            home => (home.date === date ? home.day : null),
            () => api.get<DayDashboard>('/dashboard/today'),
          )
        : () => api.get<DayDashboard>(`/dashboard/day?date=${date}`),
    staleTime: date === today() ? FRESH.today : FRESH.pastDay,
  });

const METRICS: Metric[] = ['calories', 'protein', 'carbs', 'fat', 'sugar', 'fiber', 'sodium'];

/** Every nutrient's chart for a range. A server from before it could answer for all at once is asked for each. */
async function allTrends(range: TrendRange): Promise<AllTrends> {
  try {
    return await api.get<AllTrends>(`/dashboard/trends?metric=all&range=${range}`);
  } catch (err) {
    if (!(err instanceof ApiError) || err.status !== 400) throw err;
    const each = await Promise.all(METRICS.map(metric => api.get<Trends>(`/dashboard/trends?metric=${metric}&range=${range}`)));
    return { range, metrics: Object.fromEntries(each.map(t => [t.metric, t])) as AllTrends['metrics'] };
  }
}

/** One nutrient over a range. All of them come in one answer, so changing nutrient asks for nothing. */
export const useTrends = (metric: Metric, range: TrendRange) =>
  useQuery({
    queryKey: ['dashboard', 'trends', range],
    queryFn: () => allTrends(range),
    select: all => all.metrics[metric],
    staleTime: FRESH.trends,
  });

/** Every nutrient over a range at once, from the same answer (and cache) as useTrends. */
export const useAllTrends = (range: TrendRange) =>
  useQuery({
    queryKey: ['dashboard', 'trends', range],
    queryFn: () => allTrends(range),
    staleTime: FRESH.trends,
  });

// ── meals ──

export const useMeal =(id: string) =>
  useQuery({ queryKey: ['meals', id], queryFn: () => api.get<Meal>(`/meals/${id}`), staleTime: FRESH.ownLists });

export const useRecentMeals = () =>
  useQuery({ queryKey: ['meals', 'recent'], queryFn: () => api.get<Meal[]>('/meals/recent'), staleTime: FRESH.ownLists });

/** Meals the user marked as favourites, for logging again in one tap. */
export const useFavoriteMeals = () =>
  useQuery({ queryKey: ['meals', 'favorites'], queryFn: () => api.get<Meal[]>('/meals/favorites'), staleTime: FRESH.ownLists });

export function useSetMealFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; favorite: boolean }) =>
      v.favorite ? api.put(`/meals/${v.id}/favorite`) : api.delete(`/meals/${v.id}/favorite`),
    // Nothing about the day changes but the heart on that meal.
    onSuccess: (_result, v) => {
      for (const date of daysWithMeal(qc, v.id)) {
        patchDay(qc, date, day => ({ ...day, meals: day.meals.map(m => (m.id === v.id ? { ...m, isFavorite: v.favorite } : m)) }));
      }
      qc.invalidateQueries({ queryKey: ['meals'] });
    },
  });
}

export function useCreateMeal() {
  const changed = useMealChanged();
  return useMutation({
    mutationFn: (input: MealInput) => api.post<Meal>('/meals', input),
    onSuccess: (meal, input) => changed([meal.logDate], { planned: !!input.mealPlanItemId }),
  });
}

export function useUpdateMeal(id: string) {
  const changed = useMealChanged();
  return useMutation({
    mutationFn: (input: Partial<MealInput>) => api.patch<Meal>(`/meals/${id}`, input),
    onSuccess: meal => changed([meal.logDate]),
  });
}

export function useDeleteMeal() {
  const qc = useQueryClient();
  const changed = useMealChanged();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/meals/${id}`),
    onSuccess: (_result, id) => {
      const days = daysWithMeal(qc, id);
      // A meal that is on no day kept here: every day is asked for again.
      if (days.length === 0) qc.invalidateQueries({ queryKey: ['dashboard'] });
      // It may have been a meal of the plan, which then offers it again.
      changed(days, { planned: true });
    },
  });
}

export function useRelogMeal() {
  const changed = useMealChanged();
  return useMutation({
    mutationFn: (v: { id: string; mealType?: MealType; logDate?: string }) =>
      api.post<Meal>(`/meals/${v.id}/relog`, { mealType: v.mealType, logDate: v.logDate }),
    onSuccess: meal => changed([meal.logDate]),
  });
}

// ── AI ──

/** How many times an analysis is asked for again after the connection dropped under it. */
const ANALYZE_RETRIES = 6;
const ANALYZE_RETRY_WAIT_MS = 2500;

/** Resolves once the app is on screen again; at once when it already is. */
function whenAppIsOpen(): Promise<void> {
  if (AppState.currentState === 'active') return Promise.resolve();
  return new Promise(resolve => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      sub.remove();
      resolve();
    });
  });
}

/**
 * Asks the AI to read a meal. This takes several seconds, and a phone cuts an app's
 * connection when the user switches to another app meanwhile. The server carries on with
 * the work regardless, so the request carries an id of its own: when the connection drops,
 * the same request is sent again once the app is back, and the server answers it with the
 * result it already has instead of starting over.
 */
export async function analyzeMeal(input: AnalyzeInput): Promise<Analysis> {
  const body = { ...input, requestId: newRunId() };
  for (let attempt = 0; ; attempt++) {
    try {
      return await api.post<Analysis>('/ai/analyze', body, { noQueue: true });
    } catch (err) {
      const lostConnection = err instanceof ApiError && (err.status === 0 || err.code === 'AI_STILL_WORKING');
      if (!lostConnection || attempt >= ANALYZE_RETRIES) throw err;
      await whenAppIsOpen();
      await new Promise(resolve => setTimeout(resolve, ANALYZE_RETRY_WAIT_MS));
    }
  }
}

/** Turning speech into words, and words into speech, takes the server a few seconds. */
const SPEECH_TIMEOUT_MS = 30_000;

export const transcribeSpeech = (recording: { audioBase64: string; mediaType: string }) =>
  api.post<Transcript>('/ai/speech/transcribe', recording, { noQueue: true, timeoutMs: SPEECH_TIMEOUT_MS });

/** A spoken message as it would have been typed, without the pauses and false starts. */
export const dictateMessage: typeof transcribeSpeech = recording =>
  api.post<Transcript>('/ai/speech/dictate', recording, { noQueue: true, timeoutMs: SPEECH_TIMEOUT_MS });

/** The coach's spoken answer to a meal that is not saved yet. */
export const coachOnMeal = async (meal: { items: MealItem[]; language: string; logDate: string }) =>
  api.post<CoachAnswer>(
    '/ai/speech/coach',
    {
      language: meal.language,
      voice: (await coachVoice()) ?? undefined,
      logDate: meal.logDate,
      items: meal.items.map(i => ({ name: i.name, quantity: i.quantity, unit: i.unit, caloriesKcal: i.caloriesKcal, proteinG: i.proteinG })),
    },
    { noQueue: true, timeoutMs: SPEECH_TIMEOUT_MS },
  );

export const useAnalyze = () => useMutation({ mutationFn: analyzeMeal });

/** False when the server has no AI provider configured; the AI ways of logging are hidden then. */
export const useAiStatus = () =>
  useQuery({
    queryKey: ['ai', 'status'],
    queryFn: fromHome(
      home => ({ available: home.aiAvailable }),
      () => api.get<{ available: boolean }>('/ai/status'),
    ),
    staleTime: FRESH.catalogue,
  });

export const useRecommendations = () =>
  useMutation({
    mutationFn: (input: { mealType?: MealType; count?: number }) =>
      api.post<Recommendations>('/ai/recommendations/meals', input),
  });

// ── reports ──

/**
 * The day's report. It carries the whole day (its meals too), which is kept as that day's
 * answer as well: the screens that show the day beside the report ask for nothing more.
 */
export function useDailyReport(date: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['dashboard', 'report', date],
    queryFn: async () => {
      const report = await api.get<DailyReport>(`/reports/daily?date=${date}`);
      const day = dayOfReport(report);
      if (day) qc.setQueryData(['dashboard', 'day', date], day);
      return report;
    },
    staleTime: date === today() ? FRESH.today : FRESH.pastDay,
  });
}

/** The day inside a report, or null from a server that did not yet send the meals with it. */
export function dayOfReport(report: DailyReport): DayDashboard | null {
  if (!report.meals) return null;
  const { date, totals, targets, remaining, meals, streak, longestStreak, macroSplit, byMealType, water, exercise } = report;
  return { date, totals, targets, remaining, meals, streak, longestStreak, macroSplit, byMealType, water, exercise };
}

export const useSendReport = () =>
  useMutation({
    /** With nothing given: today's report, over both channels. */
    mutationFn: (input: { date?: string; email?: boolean; push?: boolean } | void) =>
      api.post<{ sent: { email: boolean; push: number } }>('/reports/daily/send', input ?? {}),
  });

// ── foods ──

export const useFoodSearch = (search: string) =>
  useQuery({
    queryKey: ['foods', 'search', search],
    queryFn: () => api.get<Food[]>(`/foods?search=${encodeURIComponent(search)}`),
    placeholderData: prev => prev,
    staleTime: FRESH.search,
  });

/** Foods that mean what was typed, for a search that found none by its letters: "दही" finds Curd. */
export const useClosestFoods = (search: string, wanted: boolean) =>
  useQuery({
    queryKey: ['foods', 'closest', search],
    enabled: wanted && search.length >= 2 && search.length <= 60,
    queryFn: async () => {
      const all = await api.get<Food[]>('/foods?search=&limit=50');
      const { names } = await api.post<{ names: string[] }>('/ai/foods/match', { query: search, foods: all.map(f => f.name) }, { noQueue: true });
      return names.flatMap(name => all.find(f => f.name === name) ?? []);
    },
    staleTime: FRESH.search,
    retry: false,
  });

export const useRecentFoods = () =>
  useQuery({ queryKey: ['foods', 'recent'], queryFn: () => api.get<Food[]>('/foods/recent'), staleTime: FRESH.ownLists });

/** "What to eat?": healthy dishes for a meal, optionally only the quick ones and only what a diet allows. */
export const useFoodIdeas = (mealType: MealType, easy: boolean, diet?: IdeaDiet) =>
  useQuery({
    queryKey: ['foods', 'ideas', mealType, easy, diet ?? 'all'],
    queryFn: () => api.get<Food[]>(`/foods/ideas?mealType=${mealType}&easy=${easy}${diet ? `&diet=${diet}` : ''}`),
    staleTime: FRESH.catalogue,
  });

export const RATINGS_PAGE = 30;
/** The most the list grows to; past that, searching finds a food faster than scrolling. */
const RATINGS_MAX = 100;

/** Foods ranked by health rating: the ratings section. A shelf narrows it to one kind of packaged product. */
export const useFoodRatings = (
  search: string,
  order: 'best' | 'worst',
  kind: 'all' | 'packaged' | 'basic',
  category?: ProductCategory,
) =>
  // A page at a time: the list starts short so it draws fast, and "Show more" brings only the next page.
  useInfiniteQuery({
    queryKey: ['foods', 'ratings', search, order, kind, category ?? 'all'],
    queryFn: ({ pageParam }) =>
      api.get<FoodRatings>(
        `/foods/ratings?search=${encodeURIComponent(search)}&order=${order}&kind=${kind}&limit=${RATINGS_PAGE}&offset=${pageParam}${category ? `&category=${category}` : ''}`,
      ),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => {
      const loaded = pages.reduce((n, page) => n + page.foods.length, 0);
      return last.foods.length > 0 && loaded < Math.min(last.total, RATINGS_MAX) ? loaded : undefined;
    },
    // The screen sees one list, whatever number of pages it came in.
    select: (data): FoodRatings => ({ total: data.pages[0]?.total ?? 0, foods: data.pages.flatMap(page => page.foods) }),
    placeholderData: prev => prev,
    staleTime: FRESH.ratings,
  });

/** The shelves of packaged products, with how many rated products are on each. */
export const useFoodCategories = () =>
  useQuery({
    queryKey: ['foods', 'categories'],
    queryFn: () => api.get<CategoryCount[]>('/foods/categories'),
    staleTime: FRESH.catalogue,
  });

/** The rating page of one food: the food with its ingredients, and better rated alternatives. */
/** Meal of the day and product of the day, for the user's own calendar day. */
export const useDailyPicks = (date: string) =>
  useQuery({
    queryKey: ['foods', 'picks', date],
    queryFn: fromHome(
      home => (home.date === date ? home.picks : null),
      () => api.get<DailyPicks>(`/picks/today?date=${date}`),
    ),
    staleTime: FRESH.team,
  });

/**
 * Which switchable parts of the app are on. Everything counts as on until the server has
 * answered, and when it cannot be reached, so a switch only ever hides something on purpose.
 */
export function useFeatures(): Features {
  const { data } = useQuery({
    queryKey: ['features'],
    queryFn: fromHome(
      home => home.features,
      () => api.get<Features>('/picks/features'),
    ),
    staleTime: FRESH.team,
  });
  return { meal_of_the_day: true, product_of_the_day: true, food_ratings: true, meal_ideas: true, ...data };
}

export const useFoodRating = (id: string | undefined) =>
  useQuery({
    queryKey: ['foods', 'rating', id],
    queryFn: () => api.get<FoodRatingPage>(`/foods/${id}/rating`),
    enabled: !!id,
    staleTime: FRESH.ratings,
  });

/** The server gives a web search up to 40 s, after our catalogue and Open Food Facts. */
const BARCODE_TIMEOUT_MS = 60_000;

/** Looks up a packaged product by the barcode on its pack. */
export function useBarcodeLookup() {
  const qc = useQueryClient();
  return useMutation({
    // A pack nobody has scanned before may be searched for on the web, which takes a while.
    mutationFn: (barcode: string) => api.get<Food>(`/foods/barcode/${encodeURIComponent(barcode)}`, { timeoutMs: BARCODE_TIMEOUT_MS }),
    // Kept as that food's own answer: the screens it is added to next do not ask for it again.
    onSuccess: food => qc.setQueryData(['foods', 'detail', food.id], food),
  });
}

/** Asks the team to add a product a scan did not find. Products are only added by the team. */
/** Sends in a photo of a food that has none. The team checks it before it shows; the answer says how many this user has sent. */
export const useContributePhoto = () =>
  useMutation({
    mutationFn: ({ foodId, imageBase64 }: { foodId: string; imageBase64: string }) =>
      api.post<{ id: string; contributions: number }>(`/foods/${foodId}/photo`, { imageBase64 }),
  });

export const useRequestProduct = () =>
  useMutation({ mutationFn: (barcode: string) => api.post<{ requested: boolean }>('/foods/requests', { barcode }) });

/** A food new to the lists: searches may now find it, and the ratings may rank it. */
function foodAdded(qc: QueryClient, food: Food) {
  qc.setQueryData(['foods', 'detail', food.id], food);
  qc.invalidateQueries({ queryKey: ['foods', 'search'] });
  staleLater(qc, ['foods', 'ratings']);
}

/**
 * A food that is not in the list: the AI works out one serving of it from its name and it
 * joins the shared list. Returns the food, ready to be added to a meal or a plan.
 */
export function useEstimateFood() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (name: string) => api.post<Food>('/ai/foods/estimate', { name }),
    onSuccess: food => foodAdded(qc, food),
  });
}

export const useFavoriteFoods = () =>
  useQuery({ queryKey: ['foods', 'favorites'], queryFn: () => api.get<Food[]>('/foods/favorites'), staleTime: FRESH.ownLists });

export function useCreateFood() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FoodInput) => api.post<Food>('/foods', input),
    onSuccess: food => foodAdded(qc, food),
  });
}

/** One food. Opens with what a list already had of it, when one did, and asks only once that is old. */
export function useFood(id: string | undefined) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['foods', 'detail', id],
    queryFn: () => api.get<Food>(`/foods/${id}`),
    enabled: !!id,
    staleTime: FRESH.ownLists,
    initialData: () => (id ? foodFromLists(qc, id)?.food : undefined),
    initialDataUpdatedAt: () => (id ? foodFromLists(qc, id)?.at : undefined),
  });
}

export function useUpdateFood() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; input: Partial<FoodInput> }) => api.patch<Food>(`/foods/${v.id}`, v.input),
    // The answer is the food as it now is: it replaces the old one wherever that is kept.
    onSuccess: food => {
      patchFood(qc, food.id, () => food);
      qc.setQueryData(['foods', 'detail', food.id], food);
      // Its new numbers can move it in a search or in the ratings, and change its rating page.
      qc.invalidateQueries({ queryKey: ['foods', 'rating', food.id] });
      staleLater(qc, ['foods', 'search']);
      staleLater(qc, ['foods', 'ratings']);
    },
  });
}

export function useDeleteFood() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.delete(`/foods/${id}`),
    onSuccess: (_result, id) => {
      qc.removeQueries({ queryKey: ['foods', 'detail', id] });
      // The lists it could be in. Shelves, ideas and picks never hold a user's own food.
      qc.invalidateQueries({ queryKey: ['foods', 'search'] });
      qc.invalidateQueries({ queryKey: ['foods', 'recent'] });
      qc.invalidateQueries({ queryKey: ['foods', 'favorites'] });
      staleLater(qc, ['foods', 'ratings']);
    },
  });
}

export function useToggleFavorite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; favorite: boolean }) =>
      v.favorite ? api.put(`/foods/${v.id}/favorite`) : api.delete(`/foods/${v.id}/favorite`),
    // The heart is turned wherever the food is kept; only the list of favourites itself is asked for again.
    onSuccess: (_result, v) => {
      patchFood(qc, v.id, food => ({ ...food, isFavorite: v.favorite }));
      qc.invalidateQueries({ queryKey: ['foods', 'favorites'] });
    },
  });
}

// ── goals ──

export const useCurrentGoal = () =>
  useQuery({ queryKey: ['goals', 'current'], queryFn: () => api.get<Goal | null>('/goals/current'), staleTime: FRESH.ownSettings });

/** Every goal the user has had, newest first. */
export const useGoals = () =>
  useQuery({ queryKey: ['goals', 'list'], queryFn: () => api.get<Goal[]>('/goals'), staleTime: FRESH.ownSettings });

export const useCalculateTargets = () =>
  useMutation({ mutationFn: (input: GoalInput) => api.post<Nutrients>('/goals/calculate', input) });

export function useSetGoal() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: GoalInput) => api.post<Goal>('/goals', input),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['goals'] });
      qc.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });
}

// ── profile ──

export const useOnboarding = () =>
  useMutation({
    mutationFn: (input: OnboardingInput) => api.post<{ profile: Profile; goal: Goal }>('/profile/onboarding', input),
  });

/** Whether a username is free, asked as the user types. Not kept: the answer can change at any moment. */
export const useUsernameCheck = (username: string, enabled: boolean) =>
  useQuery({
    queryKey: ['profile', 'username', username.trim().toLowerCase()],
    queryFn: () => api.get<UsernameCheck>(`/profile/username/check?username=${encodeURIComponent(username.trim())}`),
    enabled,
    staleTime: 0,
    gcTime: 0,
  });

export const useUpdateProfile = () =>
  useMutation({ mutationFn: (input: Partial<Profile>) => api.patch<Profile>('/profile', input) });

// ── weight ──

export const useWeights = (from: string) =>
  useQuery({
    queryKey: ['weight', from],
    queryFn: () => api.get<WeightLog[]>(`/weight?from=${from}&to=${today()}`),
    staleTime: FRESH.ownSettings,
  });

export function useLogWeight() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { weightKg: number; loggedOn?: string }) => api.post<WeightLog>('/weight', input),
    onSuccess: (log, input) => {
      qc.invalidateQueries({ queryKey: ['weight'] });
      // Today's weight is the latest there is; one for an earlier day may not be.
      if (!input.loggedOn || input.loggedOn >= today()) qc.setQueryData(LATEST_WEIGHT, log.weightKg);
      else qc.invalidateQueries({ queryKey: LATEST_WEIGHT });
    },
  });
}

/** The user's most recent weight, used to estimate calories burned. Comes with the opening answer. */
export function useLatestWeightKg(): number {
  const { data } = useQuery({
    queryKey: LATEST_WEIGHT,
    queryFn: fromHome<number | null>(
      home => home.latestWeightKg,
      async () => {
        const logs = await api.get<WeightLog[]>(`/weight?from=${addDays(today(), -365)}&to=${today()}`);
        return logs.length ? logs[logs.length - 1].weightKg : null;
      },
    ),
    staleTime: FRESH.ownSettings,
  });
  return data ?? DEFAULT_WEIGHT_KG;
}

// ── exercise ──

export const useExercise = (date: string) =>
  useQuery({ queryKey: ['exercise', date], queryFn: () => api.get<ExerciseDay>(`/exercise?date=${date}`), staleTime: FRESH.today });

export function useExerciseActions() {
  const qc = useQueryClient();
  // Both calls return the day's new summary, so nothing is asked for again.
  const store = (day: ExerciseDay) => keepExerciseDay(qc, day);
  return {
    add: useMutation({ mutationFn: (input: ExerciseInput) => api.post<ExerciseDay>('/exercise', input), onSuccess: store }),
    /** An empty name takes the name away. */
    rename: useMutation({ mutationFn: (v: { id: string; title: string }) => api.patch<ExerciseDay>(`/exercise/${v.id}`, { title: v.title }), onSuccess: store }),
    remove: useMutation({ mutationFn: (id: string) => api.delete<ExerciseDay>(`/exercise/${id}`), onSuccess: store }),
  };
}

/** The day's steps as counted by the phone: one entry a day, replaced each time. */
export function useSetPhoneSteps() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { date: string; steps: number; caloriesKcal: number }) =>
      api.put<ExerciseDay>('/exercise/steps', { logDate: v.date, steps: v.steps, caloriesKcal: v.caloriesKcal }),
    // Sent every few minutes: the answer is the day's new activity, and nothing is asked for again.
    onSuccess: day => keepExerciseDay(qc, day),
  });
}

/** One run from the account, for a run that is not among the recent ones kept on this phone. */
export const useRun = (id: string | undefined, enabled: boolean) =>
  useQuery({
    queryKey: ['runs', 'one', id],
    queryFn: () => api.get<Run>(`/runs/${id}`),
    enabled: enabled && !!id,
    retry: false,
    staleTime: FRESH.ownSettings,
  });

/**
 * Which maps the server lets the app use, as switched in its system properties.
 * `available`: Mapbox map pictures (the map look for a run's picture is hidden without them).
 * `google`: the live Google map; a server from before that switch existed says nothing, and it is on.
 */
export interface MapStatus {
  available: boolean;
  google?: boolean;
}
const mapStatusOf = (home: Home): MapStatus => ({ available: home.mapAvailable, google: home.googleMapAvailable });

export const useMapStatus = () =>
  useQuery({
    queryKey: ['runs', 'map', 'status'],
    queryFn: fromHome(mapStatusOf, () => api.get<MapStatus>('/runs/map/status')),
    staleTime: FRESH.catalogue,
  });

// ── legal ──

/** Open to everyone: it is also shown to someone who has not signed in. */
export const usePrivacyPolicy = () =>
  useQuery({
    queryKey: ['legal', 'privacy'],
    queryFn: () => api.get<PrivacyPolicy>('/legal/privacy', { auth: false }),
    staleTime: 60 * 60_000,
    retry: false,
  });

/** The terms and conditions; open to everyone, like the privacy policy. */
export const useTerms = () =>
  useQuery({
    queryKey: ['legal', 'terms'],
    queryFn: () => api.get<Terms>('/legal/terms', { auth: false }),
    staleTime: 60 * 60_000,
    retry: false,
  });

// ── meal plans ──

export const usePlans = () =>
  useQuery({ queryKey: ['plans', 'list'], queryFn: () => api.get<MealPlan[]>('/meal-plans'), staleTime: FRESH.ownLists });

/** One plan. Opens with what the list of plans had of it, and asks only once that is old. */
export function usePlan(id: string) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['plans', 'detail', id],
    queryFn: () => api.get<MealPlan>(`/meal-plans/${id}`),
    staleTime: FRESH.ownLists,
    initialData: () => qc.getQueryData<MealPlan[]>(['plans', 'list'])?.find(plan => plan.id === id),
    initialDataUpdatedAt: () => qc.getQueryState(['plans', 'list'])?.dataUpdatedAt,
  });
}

// The day is part of the name, so that what was kept for yesterday is not shown as today's.
export const usePlanToday = () =>
  useQuery({
    queryKey: ['plans', 'today', today()],
    queryFn: fromHome(
      home => (home.date === today() ? home.planToday : null),
      () => api.get<PlanToday>('/meal-plans/active/today'),
    ),
    staleTime: FRESH.today,
  });

export function usePlanActions() {
  const qc = useQueryClient();
  const mealChanged = useMealChanged();
  const refreshPlans = () => qc.invalidateQueries({ queryKey: ['plans'] });
  return {
    create: useMutation({
      mutationFn: (input: MealPlanInput) => api.post<MealPlan>('/meal-plans', input),
      onSuccess: refreshPlans,
    }),
    update: useMutation({
      mutationFn: (v: { id: string; input: MealPlanInput }) => api.patch<MealPlan>(`/meal-plans/${v.id}`, v.input),
      onSuccess: refreshPlans,
    }),
    activate: useMutation({
      mutationFn: (id: string) => api.post<MealPlan>(`/meal-plans/${id}/activate`),
      onSuccess: refreshPlans,
    }),
    deactivate: useMutation({
      mutationFn: () => api.post<{ active: boolean }>('/meal-plans/active/deactivate'),
      onSuccess: refreshPlans,
    }),
    /** Logs every meal of one day of a plan into today's diary, active plan or not. */
    logDay: useMutation({
      mutationFn: (v: { id: string; dayIndex: number }) =>
        api.post<Meal[]>(`/meal-plans/${v.id}/log`, { dayIndex: v.dayIndex }),
      onSuccess: meals => mealChanged(meals.map(m => m.logDate), { planned: true }),
    }),
    remove: useMutation({ mutationFn: (id: string) => api.delete(`/meal-plans/${id}`), onSuccess: refreshPlans }),
    logMeal: useMutation({
      mutationFn: (mealType: MealType) => api.post<Meal>('/meal-plans/items/log', { mealType }),
      onSuccess: meal => mealChanged([meal.logDate], { planned: true }),
    }),
  };
}

// ── water ──

export const useWater = (date: string) =>
  useQuery({
    queryKey: ['water', date],
    queryFn: fromHome(
      home => (home.date === date ? home.water : null),
      () => api.get<WaterDay>(`/water?date=${date}`),
    ),
    staleTime: FRESH.today,
  });

const WATER_CHANGE = ['water', 'change'];

/** A day's water with its totals worked out again from the entries. */
function withWaterLogs(day: WaterDay, logs: WaterDay['logs']): WaterDay {
  const totalMl = logs.reduce((sum, l) => sum + l.amountMl, 0);
  return { ...day, logs, totalMl, remainingMl: Math.max(0, day.goalMl - totalMl), goalMet: totalMl >= day.goalMl };
}

/**
 * Adding or removing water shows on screen at once; the server is told in the background.
 * If it refuses, the screen goes back to what the server has.
 */
export function useWaterActions() {
  const qc = useQueryClient();
  // Ready before the first tap, so the gulp lands on it.
  useEffect(() => {
    loadGulp();
  }, []);

  /** Applies a change to the cached day right away, on the water screen and on Today / Diary. */
  const showNow = (date: string, change: (logs: WaterDay['logs']) => WaterDay['logs']) => {
    const before = qc.getQueryData<WaterDay>(['water', date]);
    if (!before) return;
    const after = withWaterLogs(before, change(before.logs));
    // The drink that takes today over its goal is celebrated, once, as it is logged.
    if (date === today() && !before.goalMet && after.goalMet) celebrate('water');
    qc.setQueryData(['water', date], after);
    qc.setQueryData<DayDashboard>(['dashboard', 'day', date], day =>
      day?.water ? { ...day, water: { totalMl: after.totalMl, goalMl: after.goalMl, goalMet: after.goalMet } } : day,
    );
  };

  // Both calls return the day's new summary. With several taps in a row, only the answer to
  // the last one is used, so the number does not jump back while earlier answers arrive.
  const confirmed = (day: WaterDay) => {
    if (qc.isMutating({ mutationKey: WATER_CHANGE }) > 1) return;
    qc.setQueryData(['water', day.date], day);
    // The day's own numbers take the water from the same answer; nothing is asked for again.
    patchDay(qc, day.date, d => (d.water ? { ...d, water: { totalMl: day.totalMl, goalMl: day.goalMl, goalMet: day.goalMet } } : d));
    // Whether the day's water goal was met, and the report's words about it.
    staleLater(qc, ['goals', 'progress']);
    staleLater(qc, ['dashboard', 'report']);
  };
  const refused = () => {
    qc.invalidateQueries({ queryKey: ['water'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  return {
    add: useMutation({
      mutationKey: WATER_CHANGE,
      mutationFn: (v: { amountMl: number; logDate?: string }) => api.post<WaterDay>('/water', v),
      onMutate: v => {
        // The buttons play it themselves as they are touched; this covers every other way in.
        playGulpIfQuiet();
        const date = v.logDate ?? today();
        showNow(date, logs => [...logs, { id: pendingId(), amountMl: v.amountMl, logDate: date, loggedAt: new Date().toISOString() }]);
      },
      onSuccess: confirmed,
      onError: refused,
    }),
    remove: useMutation({
      mutationKey: WATER_CHANGE,
      mutationFn: (id: string) => api.delete<WaterDay>(`/water/${id}`),
      onMutate: id => {
        for (const [key, day] of qc.getQueriesData<WaterDay>({ queryKey: ['water'] })) {
          if (day?.logs?.some(l => l.id === id)) showNow(String(key[1]), logs => logs.filter(l => l.id !== id));
        }
      },
      onSuccess: confirmed,
      onError: refused,
    }),
  };
}

// ── settings ──

export const useSettings = () =>
  useQuery({
    queryKey: ['settings'],
    queryFn: fromHome(
      home => home.settings,
      () => api.get<Settings>('/settings'),
    ),
    staleTime: FRESH.ownSettings,
  });

export function useUpdateSettings() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: Partial<Settings>) => api.patch<Settings>('/settings', input),
    onSuccess: (settings, input) => {
      qc.setQueryData(['settings'], settings);
      qc.invalidateQueries({ queryKey: ['water'] });
      // The water goal is also part of the day and of the days' goal marks.
      if (input.waterGoalMl !== undefined) {
        qc.invalidateQueries({ queryKey: ['dashboard'] });
        qc.invalidateQueries({ queryKey: ['goals', 'progress'] });
      }
    },
  });
}

// ── goal tracking ──

export const useGoalProgress = (from: string, to: string) =>
  useQuery({
    queryKey: ['goals', 'progress', from, to],
    queryFn: () => api.get<GoalProgress>(`/goals/progress?from=${from}&to=${to}`),
    staleTime: FRESH.today,
  });

// ── fasting ──

/**
 * Marking a day as a fast, and starting, ending, correcting or removing a timed one. A fast
 * changes the day's numbers, the streak and the month's progress, so all of them are read again.
 */
export function useFastActions() {
  const qc = useQueryClient();
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['dashboard'] });
    qc.invalidateQueries({ queryKey: ['goals', 'progress'] });
  };
  return {
    markDay: useMutation({
      mutationFn: (v: { kind: Exclude<FastKind, 'intermittent'>; date?: string }) => api.post<Fast>('/fasts/day', v),
      onSuccess: refresh,
    }),
    start: useMutation({
      mutationFn: (v: { targetHours: number; startedAt?: string }) => api.post<Fast>('/fasts/start', v),
      onSuccess: refresh,
    }),
    end: useMutation({
      mutationFn: (v: { id: string; endedAt?: string }) => api.post<Fast>(`/fasts/${v.id}/end`, v.endedAt ? { endedAt: v.endedAt } : {}),
      onSuccess: refresh,
    }),
    update: useMutation({
      mutationFn: ({ id, ...change }: { id: string; startedAt?: string; endedAt?: string; targetHours?: number }) =>
        api.patch<Fast>(`/fasts/${id}`, change),
      onSuccess: refresh,
    }),
    remove: useMutation({
      mutationFn: (id: string) => api.delete<{ id: string }>(`/fasts/${id}`),
      onSuccess: refresh,
    }),
  };
}

// ── community ──

const FEED_KEY = ['community', 'feed'];

/** Everyone's posts, newest first, loaded a page at a time. */
export const useCommunityFeed = () =>
  useInfiniteQuery({
    queryKey: FEED_KEY,
    queryFn: ({ pageParam }) =>
      api.get<CommunityFeed>(`/community/posts?limit=20${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`),
    initialPageParam: null as string | null,
    getNextPageParam: last => last.nextCursor,
    staleTime: FRESH.feed,
  });

/** Posts a meal photo or a day's report for everyone to see. */
export function useCreatePost() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: CommunityPostInput) => api.post<CommunityPost>('/community/posts', input),
    onSuccess: () => qc.invalidateQueries({ queryKey: FEED_KEY }),
  });
}

/** The plain like. The server keeps the same list of reactions (lib/community.ts). */
export const LIKE = '❤️';
export const REACTIONS = [LIKE, '🔥', '👏', '💪', '😍'];
type LikeResult = Pick<CommunityPost, 'likeCount' | 'likedByMe' | 'myReaction' | 'reactions'>;

/** Who liked a post and how: asked for when the like count is tapped. */
export const usePostLikes = (postId: string | null) =>
  useQuery({
    queryKey: ['community', 'likes', postId],
    queryFn: () => api.get<{ likes: PostLike[] }>(`/community/posts/${postId}/likes`),
    enabled: !!postId,
  });

export function useCommunityActions() {
  const qc = useQueryClient();
  /** Changes the loaded feed in place: a post is replaced, or dropped when `change` returns null. */
  const patch = (id: string, change: (post: CommunityPost) => CommunityPost | null) =>
    qc.setQueryData<InfiniteData<CommunityFeed>>(FEED_KEY, feed =>
      feed && {
        ...feed,
        pages: feed.pages.map(page => ({
          ...page,
          posts: page.posts.flatMap(p => (p.id === id ? (change(p) ?? []) : p)),
        })),
      },
    );
  const drop = (id: string) => patch(id, () => null);

  return {
    // A like is one of the reactions (the heart when none is named). It shows at once; the
    // server's own counts replace the guess when it answers.
    like: useMutation({
      mutationFn: ({ id, like, reaction }: { id: string; like: boolean; reaction?: string }) =>
        like
          ? api.put<LikeResult>(`/community/posts/${id}/like`, reaction ? { reaction } : {})
          : api.delete<LikeResult>(`/community/posts/${id}/like`),
      onMutate: ({ id, like, reaction = LIKE }) => {
        patch(id, p => {
          const was = p.myReaction ?? (p.likedByMe ? LIKE : null);
          const now = like ? reaction : null;
          if (was === now) return p;
          // Take this user's like off the reaction it was on, and put it on the new one.
          const counts = new Map((p.reactions ?? []).map(r => [r.emoji, r.count]));
          if (was) counts.set(was, (counts.get(was) ?? 1) - 1);
          if (now) counts.set(now, (counts.get(now) ?? 0) + 1);
          const reactions = [...counts].filter(([, count]) => count > 0).map(([emoji, count]) => ({ emoji, count, mine: emoji === now }));
          reactions.sort((x, y) => y.count - x.count);
          return { ...p, likedByMe: like, myReaction: now, reactions, likeCount: Math.max(0, p.likeCount + (now ? 1 : 0) - (was ? 1 : 0)) };
        });
      },
      onSuccess: (result, { id }) => {
        patch(id, p => ({ ...p, ...result }));
        qc.invalidateQueries({ queryKey: ['community', 'likes', id] });
      },
      onError: () => qc.invalidateQueries({ queryKey: FEED_KEY }),
    }),
    remove: useMutation({
      mutationFn: (id: string) => api.delete<{ id: string }>(`/community/posts/${id}`),
      onSuccess: (_result, id) => {
        drop(id);
      },
    }),
    /** Flags a post as not belonging here; it then stops showing for this user. */
    report: useMutation({
      mutationFn: (id: string) => api.post<{ id: string }>(`/community/posts/${id}/report`, {}),
      onSuccess: (_result, id) => {
        drop(id);
      },
    }),
  };
}

type CommentThread = { comments: CommunityComment[] };

/** What people wrote under one post, oldest first. Loaded when the thread is opened. */
export const usePostComments = (postId: string | null) =>
  useQuery({
    queryKey: ['community', 'comments', postId],
    queryFn: () => api.get<CommentThread>(`/community/posts/${postId}/comments`),
    enabled: !!postId,
  });

export function useCommentActions(postId: string) {
  const qc = useQueryClient();
  /** Puts what the server says about the post (its counts, its reactions) into the feed. */
  const setPost = (change: Partial<CommunityPost>) =>
    qc.setQueryData<InfiniteData<CommunityFeed>>(FEED_KEY, feed =>
      feed && {
        ...feed,
        pages: feed.pages.map(page => ({
          ...page,
          posts: page.posts.map(p => (p.id === postId ? { ...p, ...change } : p)),
        })),
      },
    );
  const key = ['community', 'comments', postId];
  /** The newest written comment of a thread, as the feed shows it under the post. */
  const latestOf = (comments: CommunityComment[]) => {
    const last = comments[comments.length - 1];
    return last ? { name: last.author.name, body: last.body } : null;
  };
  return {
    add: useMutation({
      mutationFn: (body: string) =>
        api.post<CommentThread & { commentCount: number }>(`/community/posts/${postId}/comments`, { body }),
      onSuccess: ({ commentCount, comments }) => {
        qc.setQueryData<CommentThread>(key, { comments });
        setPost({ commentCount, latestComment: latestOf(comments) });
      },
    }),
    remove: useMutation({
      mutationFn: (commentId: string) =>
        api.delete<{ id: string; commentCount: number }>(`/community/posts/${postId}/comments/${commentId}`),
      onSuccess: ({ id, commentCount }) => {
        const left = (qc.getQueryData<CommentThread>(key)?.comments ?? []).filter(c => c.id !== id);
        qc.setQueryData<CommentThread>(key, thread => thread && { comments: left });
        setPost({ commentCount, latestComment: latestOf(left) });
      },
    }),
  };
}

// ── reports shared between users, and dietitians ──

/** What the badge on the profile button shows. Asked again every minute while the app is open. */
export const useShareSummary = () =>
  useQuery({ queryKey: ['shares', 'summary'], queryFn: () => api.get<ShareSummary>('/shares/summary'), refetchInterval: 60_000 });

export const useSharePeople = (direction: ShareDirection) =>
  useQuery({ queryKey: ['shares', 'people', direction], queryFn: () => api.get<SharePeople>(`/shares/people?direction=${direction}`) });

export const useShareList = (userId: string, direction: ShareDirection) =>
  useQuery({
    queryKey: ['shares', 'with', userId, direction],
    queryFn: () => api.get<ShareList>(`/shares/with/${userId}?direction=${direction}`),
    enabled: !!userId,
  });

/** One shared report. Opening it marks it as seen on the server, so the counts are asked for again. */
export function useSharedReport(shareId: string | null) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: ['shares', 'report', shareId],
    queryFn: async () => {
      const report = await api.get<SharedReport>(`/shares/${shareId}`);
      qc.invalidateQueries({ queryKey: ['shares', 'summary'] });
      qc.invalidateQueries({ queryKey: ['shares', 'people'] });
      return report;
    },
    enabled: !!shareId,
    // A report is kept as it was when shared, so it never needs asking for twice.
    staleTime: Infinity,
  });
}

export function useShareActions() {
  const qc = useQueryClient();
  const changed = () => qc.invalidateQueries({ queryKey: ['shares'] });
  return {
    /** Sends a day's report to the user with this username. */
    send: useMutation({
      mutationFn: (input: { username: string; date: string }) => api.post<{ id: string; date: string; to: Person }>('/shares', input),
      onSuccess: changed,
    }),
    remove: useMutation({ mutationFn: (shareId: string) => api.delete<{ id: string }>(`/shares/${shareId}`), onSuccess: changed }),
    /** Asked before a typed username is picked to send to. The question is "is it free?": a name that is taken is somebody's. */
    find: useMutation({
      mutationFn: (username: string) => api.get<UsernameCheck>(`/profile/username/check?username=${encodeURIComponent(username)}`),
    }),
  };
}
