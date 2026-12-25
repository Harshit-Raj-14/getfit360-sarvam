import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { DayDashboard } from '@/api/types';
import { AutoScanFound } from '@/components/AutoScanFound';
import { BurnFill } from '@/components/BurnFill';
import { AnimatedPressable, tap, usePressScale } from '@/components/Button';
import { MealSection } from '@/components/DayParts';
import { PicksOfTheDay } from '@/components/PicksOfTheDay';
import { PlannedPicks } from '@/components/PlannedPicks';
import { Ring, useEased } from '@/components/Ring';
import { PageTitle, Screen } from '@/components/Screen';
import { WaterFill } from '@/components/WaterFill';
import { TrackCard } from '@/components/TrackCard';
import { useTracking } from '@/lib/runTracker';
import { T } from '@/components/T';
import { Card, ErrorState, Loading, Skeleton } from '@/components/ui';
import { useDay, useFeatures, usePlanActions, usePlanToday, useSettings, useWater, useWaterActions } from '@/hooks/queries';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { formatMinutes } from '@/lib/exercise';
import { rememberDay, useLastDay } from '@/lib/lastDay';
import { useOfflineStatus } from '@/lib/offline';
import { shortDate, today } from '@/lib/dates';
import { MEAL_TYPES, mealLabel, mealOfTheMoment } from '@/lib/meals';
import { DEFAULT_MEAL_TIMES } from '@/lib/reminders';
import { playGulp, useGulpReady } from '@/lib/sounds';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { type ColorName, space, useTheme } from '@/theme';

/** What this tab shows, so that it is brought up to date when it is come back to. */
const TODAY_SHOWS = ['dashboard', 'water', 'plans', 'settings', 'foods', 'features'];
/** How long the day may sit waiting with no request on its way before it is asked for again. */
const STALLED_AFTER_MS = 3000;

export default function Today() {
  const date = today();
  // The page as it last was is shown straight away, and the server's answer replaces it.
  const day = useDay(date, true, useLastDay(date));
  const plan = usePlanToday();
  const { logMeal } = usePlanActions();
  const features = useFeatures();
  useRefreshOnFocus(TODAY_SHOWS);
  const { online } = useOfflineStatus();

  const real = day.isPlaceholderData ? undefined : day.data;
  useEffect(() => {
    if (real && real.date === today()) rememberDay(real);
  }, [real]);

  // The day still not here and nothing on its way for it: a request started while the phone
  // briefly seemed offline (as it can just after opening) is paused, and was not always picked
  // up again, which left this page loading until it was left and come back to. Asked again.
  const stalled = (day.isPending || day.isPlaceholderData) && day.fetchStatus !== 'fetching' && online;
  const { refetch } = day;
  useEffect(() => {
    if (!stalled) return;
    const timer = setTimeout(() => refetch(), STALLED_AFTER_MS);
    return () => clearTimeout(timer);
  }, [stalled, refetch]);

  // Only a pull shows the pull's spinner; any other asking is shown by the refresh button.
  const [pulling, setPulling] = useState(false);
  const pull = () => {
    setPulling(true);
    day.refetch().finally(() => setPulling(false));
  };

  const nextPlanned = plan.data?.meals.find(m => !m.logged);
  const tracking = useTracking().status !== 'idle';

  return (
    <Screen edges={['left', 'right']} onRefresh={pull} refreshing={pulling}>
      <PageTitle
        title="Today"
        right={
          <>
            <RefreshButton busy={day.isFetching && !pulling} onPress={() => day.refetch()} />
            <InsightButton date={date} />
          </>
        }
      />
      <AutoScanFound />

      {/* A failed refresh leaves what is already shown in place: the error is only for an empty page. */}
      {!day.data && day.isError ? (
        <ErrorState error={day.error} onRetry={() => day.refetch()} />
      ) : !day.data ? (
        <Loading>
          <TodaySkeleton />
        </Loading>
      ) : (
        <>
          <DailyBudget day={day.data} />

          {/* Starting a run lives in Activity; a run already under way still shows here, so it is not lost. */}
          {tracking && <TrackCard />}

          <T v="h2" style={styles.heading}>
            Water and activity
          </T>
          <View style={styles.pair}>
            <WaterTile date={date} />
            <ActivityTile exercise={day.data.exercise} />
          </View>

          <PicksOfTheDay date={date} />

          {nextPlanned && plan.data?.plan && (
            <PlannedPicks
              plan={plan.data.plan}
              meal={nextPlanned}
              logging={logMeal.isPending}
              onLogAll={() =>
                logMeal.mutate(nextPlanned.mealType, {
                  onSuccess: () => toast(`Added to ${mealLabel(nextPlanned.mealType).toLowerCase()}`),
                })
              }
            />
          )}

          <Intake day={day.data} date={date} />

          {features.meal_ideas && (
            <Card padded={false} style={styles.heading}>
              <LinkRow
                icon="bulb"
                title="Confused about what to eat?"
                hint="Have a look at healthy ideas for every meal"
                onPress={() => router.push('/ideas')}
              />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

/** The page's first cards in outline while the day loads, so nothing moves when it arrives. */
function TodaySkeleton() {
  return (
    <>
      <Card style={styles.budgetCard}>
        <View style={styles.calories}>
          <Skeleton width={132} height={132} round />
          <Skeleton width={110} height={12} />
        </View>
        <View style={styles.macros}>
          {MACROS.map(m => (
            <View key={m.key} style={styles.macro}>
              <View style={{ flex: 1, gap: 6 }}>
                <Skeleton width="70%" height={16} />
                <Skeleton width="40%" height={11} />
              </View>
              <Skeleton width={40} height={40} round />
            </View>
          ))}
        </View>
      </Card>
      <Skeleton width={170} height={20} style={styles.heading} />
      <View style={styles.pair}>
        {[0, 1].map(i => (
          <Card key={i} style={styles.tile}>
            <View style={styles.tileTop}>
              <Skeleton width={30} height={30} round />
              <Skeleton width={50} height={12} />
            </View>
            <View style={{ gap: 6 }}>
              <Skeleton width="55%" height={20} />
              <Skeleton width="75%" height={11} />
            </View>
          </Card>
        ))}
      </View>
    </>
  );
}

/**
 * What has been eaten. Only the meal it is time for shows at first, so the page is not four
 * cards long; the arrow under it opens the whole day, each meal with its own add button.
 */
function Intake({ day, date }: { day: DayDashboard; date: string }) {
  const { c } = useTheme();
  const settings = useSettings();
  const [open, setOpen] = useState(false);
  const now = mealOfTheMoment(settings.data?.mealTimes ?? DEFAULT_MEAL_TIMES);
  const shown = open ? MEAL_TYPES : MEAL_TYPES.filter(type => type.value === now);

  return (
    <>
      <View style={[styles.intakeHead, styles.heading]}>
        <T v="h2" style={{ flex: 1 }}>
          Intake
        </T>
        {/* Calories eaten: a knife and fork. The flame is for calories burned and the streak. */}
        <Ionicons name="restaurant" size={15} color={c.calories} />
        <T v="strong" num>
          {fmt(day.totals.caloriesKcal)} kcal
        </T>
      </View>
      {shown.map(type => (
        <MealSection key={type.value} mealType={type.value} meals={day.meals.filter(m => m.mealType === type.value)} date={date} />
      ))}
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        hitSlop={6}
        onPress={() => {
          tap();
          setOpen(!open);
        }}
        style={({ pressed }) => [styles.allMeals, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}
      >
        <T v="label" color="textMuted">
          {open ? `Show only ${mealLabel(now).toLowerCase()}` : 'Show all meals'}
        </T>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={16} color={c.textMuted} />
      </Pressable>
    </>
  );
}

const GLASS_ML = 250;

/** The round add button in the corner of a tile. */
function TileAdd({ label, onPress, onPressIn }: { label: string; onPress: () => void; onPressIn?: () => void }) {
  const { c } = useTheme();
  const press = usePressScale(0.88);
  return (
    <AnimatedPressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={10}
      onPressIn={() => {
        press.onPressIn();
        onPressIn?.();
      }}
      onPressOut={press.onPressOut}
      onPress={() => {
        tap();
        onPress();
      }}
      style={[styles.tileAdd, { backgroundColor: c.surfaceAlt }, press.scale]}
    >
      <Ionicons name="add" size={18} color={c.text} />
    </AnimatedPressable>
  );
}

function WaterTile({ date }: { date: string }) {
  const { c } = useTheme();
  const water = useWater(date);
  const { add } = useWaterActions();
  useGulpReady();
  const totalMl = water.data?.totalMl ?? 0;
  const goalMl = water.data?.goalMl ?? null;

  return (
    // The tile is the bucket: it fills from the bottom as water is logged, to the brim at the goal.
    <Card onPress={() => router.push('/water')} style={[styles.tile, styles.bucket]}>
      <WaterFill level={goalMl ? totalMl / goalMl : 0} color={c.carbs} />
      <View style={styles.tileTop}>
        <View style={[styles.tileIcon, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="water" size={16} color={c.carbs} />
        </View>
        <T v="label" color="textMuted" style={{ flex: 1 }}>
          Water
        </T>
        <TileAdd
          label={`Add a ${GLASS_ML} millilitre glass of water`}
          // The gulp is heard as the button is touched, not when the finger lifts.
          onPressIn={playGulp}
          onPress={() => add.mutate({ amountMl: GLASS_ML, logDate: date }, { onError: () => toast("That water couldn't be saved") })}
        />
      </View>
      <View>
        <T v="h2" num>
          {fmt(totalMl)}
          <T v="small" color="textMuted">
            {' '}
            ml
          </T>
        </T>
        <T v="caption" color="textMuted" num numberOfLines={1}>
          {goalMl !== null ? `of ${fmt(goalMl)} ml` : 'No goal set'}
        </T>
      </View>
    </Card>
  );
}

/** Calories burned that fill the Burned tile to the top. There is no burn goal to fill towards. */
const BURN_FULL_KCAL = 500;

function ActivityTile({ exercise }: { exercise?: { burnedKcal: number; minutes: number; steps: number } }) {
  const { c } = useTheme();
  const details = [
    exercise?.minutes ? formatMinutes(exercise.minutes) : null,
    exercise?.steps ? `${fmt(exercise.steps)} steps` : null,
  ].filter(Boolean);

  return (
    <Card onPress={() => router.push('/exercise')} style={[styles.tile, styles.bucket]}>
      {/* Fills, still, as calories are burned: to the top at a fixed daily amount. */}
      <BurnFill level={(exercise?.burnedKcal ?? 0) / BURN_FULL_KCAL} color={c.protein} />
      <View style={styles.tileTop}>
        <View style={[styles.tileIcon, { backgroundColor: c.surfaceAlt }]}>
          <Ionicons name="flame" size={16} color={c.fire} />
        </View>
        <T v="label" color="textMuted" style={{ flex: 1 }}>
          Burned
        </T>
        <TileAdd label="Add an activity" onPress={() => router.push('/exercise/add')} />
      </View>
      <View>
        <T v="h2" num>
          {fmt(exercise?.burnedKcal ?? 0)}
          <T v="small" color="textMuted">
            {' '}
            kcal
          </T>
        </T>
        <T v="caption" color="textMuted" num numberOfLines={1}>
          {details.length ? details.join(' · ') : 'Nothing logged yet'}
        </T>
      </View>
    </Card>
  );
}

/** One row of a card that leads somewhere: an icon, two lines and a chevron. */
function LinkRow({ icon, title, hint, onPress, divided }: { icon: keyof typeof Ionicons.glyphMap; title: string; hint: string; onPress: () => void; divided?: boolean }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${hint}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.link, divided && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }, pressed && { opacity: 0.6 }]}
    >
      <View style={[styles.linkIcon, { backgroundColor: c.brandSoft }]}>
        <Ionicons name={icon} size={18} color={c.brand} />
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <T v="strong">{title}</T>
        <T v="caption" color="textMuted">
          {hint}
        </T>
      </View>
      <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
    </Pressable>
  );
}

const MACROS: { key: 'carbsG' | 'proteinG' | 'fatG' | 'fiberG'; label: string; color: ColorName; icon: keyof typeof MaterialCommunityIcons.glyphMap; iconColor?: ColorName }[] = [
  { key: 'carbsG', label: 'Carbs', color: 'carbs', icon: 'bread-slice' },
  // The arm is drawn in a skin tone; its ring keeps protein's own colour.
  { key: 'proteinG', label: 'Protein', color: 'protein', icon: 'arm-flex', iconColor: 'skin' },
  { key: 'fatG', label: 'Fat', color: 'fat', icon: 'cheese' },
  // Fibre is counted for everyone, beside the three macros.
  { key: 'fiberG', label: 'Fibre', color: 'fiber', icon: 'barley' },
];

/** Beside the page title: the way into the day's report. */
/** Asks for the day again; turns while the day is being asked for, however that started. */
function RefreshButton({ busy, onPress }: { busy: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={busy ? 'Updating' : 'Refresh'}
      accessibilityState={{ busy }}
      disabled={busy}
      hitSlop={8}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.refresh, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}
    >
      {busy ? <ActivityIndicator size="small" color={c.brand} /> : <Ionicons name="refresh" size={16} color={c.brand} />}
    </Pressable>
  );
}

function InsightButton({ date }: { date: string }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Daily insight. How ${shortDate(date)} is going`}
      hitSlop={8}
      onPress={() => {
        tap();
        router.push({ pathname: '/report', params: { date } });
      }}
      style={({ pressed }) => [styles.insight, { backgroundColor: c.surface, opacity: pressed ? 0.6 : 1 }]}
    >
      <Ionicons name="stats-chart" size={14} color={c.brand} />
      <T v="label">Daily insight</T>
      <Ionicons name="chevron-forward" size={14} color={c.textFaint} />
    </Pressable>
  );
}

/** The day's budget on one card: calories left in a ring, and carbs, protein and fat against their goals beside it. */
function DailyBudget({ day }: { day: DayDashboard }) {
  const { c } = useTheme();
  const eaten = day.totals.caloriesKcal;
  const burned = day.exercise?.burnedKcal ?? 0;
  const goal = day.targets?.caloriesKcal ?? null;
  // Calories burned are added back to the day's budget.
  const budget = goal !== null ? goal + burned : null;
  const left = budget !== null ? budget - eaten : null;
  const over = left !== null && left < 0;
  // Counts to the new number while the ring fills, rather than jumping to it.
  const shown = useEased(left !== null ? Math.abs(left) : eaten);

  return (
    <>
      <Card style={styles.budgetCard}>
        <View style={styles.calories}>
          <Ring progress={budget ? eaten / budget : 0} size={132} stroke={11} color={c.calories} liquid>
            <T v="caption" color="textMuted">
              {left === null ? 'Eaten' : over ? 'Over by' : 'Remaining'}
            </T>
            <T v="title" num color={over ? 'danger' : 'text'}>
              {fmt(Math.round(shown))}
            </T>
            <T v="caption" color="textMuted">
              kcal
            </T>
          </Ring>
          <T v="caption" color="textMuted" num center>
            {goal !== null ? `Goal ${fmt(goal)} kcal` : 'No goal set'}
            {burned > 0 ? ` · ${fmt(burned)} burned` : ''}
          </T>
        </View>
        <View style={styles.macros}>
          {MACROS.map(m => {
            const target = day.targets?.[m.key] ?? null;
            return (
              <View key={m.key} style={styles.macro}>
                <View style={{ flex: 1 }}>
                  <T v="strong" num>
                    {fmt(day.totals[m.key] ?? 0)}
                    <T v="small" color="textMuted" num>
                      {target !== null ? ` / ${fmt(target)}g` : ' g'}
                    </T>
                  </T>
                  <T v="caption" color="textMuted">
                    {m.label}
                  </T>
                </View>
                <Ring progress={target ? (day.totals[m.key] ?? 0) / target : 0} size={40} stroke={4} color={c[m.color]}>
                  <MaterialCommunityIcons name={m.icon} size={20} color={c[m.iconColor ?? m.color]} />
                </Ring>
              </View>
            );
          })}
        </View>
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  // A little more air above each new part of the page than between the things inside it.
  heading: { marginTop: 12 },
  refresh: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  insight: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, height: 34, borderRadius: 17 },
  pair: { flexDirection: 'row', gap: 12 },
  budgetCard: { flexDirection: 'row', gap: 20 },
  // Centred top to bottom too: the macros beside it make the taller column.
  calories: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10 },
  macros: { flex: 1, justifyContent: 'space-between', gap: 10 },
  macro: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tile: { flex: 1, gap: 14 },
  bucket: { overflow: 'hidden' },
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  tileIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  tileAdd: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  linkIcon: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: space.lg + 2 },
  intakeHead: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  allMeals: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 44, borderRadius: 22 },
});
