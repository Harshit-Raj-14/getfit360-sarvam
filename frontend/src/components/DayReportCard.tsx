import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Image, Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import Svg, { Circle, Defs, LinearGradient, Path, Rect, Stop } from 'react-native-svg';
import type { DayDashboard, Insight, InsightKind, MealType, ReportActivity, ReportInsights, ReportRun, ReportSnapshot } from '@/api/types';
import { T } from '@/components/T';
import { longDate } from '@/lib/dates';
import { activityIcon, formatMinutes } from '@/lib/exercise';
import { MEAL_TYPES } from '@/lib/meals';
import { KINDS, paceText } from '@/lib/run';
import { fmt } from '@/lib/units';
import { radius } from '@/theme';
import { FINISH_COLOR, START_COLOR } from './RouteLine';

type Icon = keyof typeof Ionicons.glyphMap;

// The card is sent as a picture, so it keeps one look whatever the phone's theme is.
// Reports keep their own green look, apart from the app's blue, with a deeper green for the top.
const P = {
  paper: '#F4F4F5',
  tile: '#FFFFFF',
  line: '#E4E4E7',
  track: '#E4E4E7',
  ink: '#1B1D1A',
  muted: '#71717A',
  faint: '#A1A1AA',
  brand: '#2D6A4E',
  brandDeep: '#1C4733',
  brandSoft: '#E4ECE5',
  onBrand: '#FFFFFF',
  onBrandSoft: 'rgba(255,255,255,0.78)',
  glass: 'rgba(255,255,255,0.14)',
  // Highlights on the deep green top: a pale sage and a soft wheat, light enough to read, never neon.
  lime: '#CFE2BE',
  amber: '#EDCB8E',
  protein: '#BF6B4A',
  carbs: '#4F7FA3',
  fat: '#BF953B',
  water: '#4F86B0',
  waterSoft: '#E6EEF3',
  burn: '#BF6B4A',
  burnSoft: '#F5E8E1',
  warn: '#B05A2E',
  warnSoft: '#F6ECE4',
  plan: '#4A6F96',
  planSoft: '#E7EDF2',
};

const MAX_BADGES = 3;
const MAX_RUNS = 2;
/** The side of the square a tracked path is drawn in. Paths come fitted to a 100 x 100 box. */
const PATH_BOX = 84;
const PATH_PAD = 10;
const RING = 124;
const RING_STROKE = 12;

/** What the card draws: a day from the dashboard, or a stored report turned into the same shape. */
type CardDay = Pick<DayDashboard, 'date' | 'totals' | 'targets' | 'remaining' | 'streak' | 'water' | 'exercise'> & {
  meals: { id: string; mealType: MealType; title?: string | null; items: { name: string }[]; totals: { caloriesKcal: number } }[];
};

/** A stored report as the card wants it: one entry per meal of the day. */
export function snapshotDay(report: ReportSnapshot): CardDay {
  return {
    ...report,
    meals: report.meals.map(m => ({
      id: m.mealType,
      mealType: m.mealType,
      items: m.foods.map(name => ({ name })),
      totals: { caloriesKcal: m.caloriesKcal },
    })),
  };
}

interface Props {
  day: CardDay;
  /** What went well, what did not and what to do next. Without it the card shows the numbers only. */
  insights?: ReportInsights;
  /** What the user did that day: a badge for each at the top. */
  activities?: ReportActivity[];
  /** Runs and walks tracked with the app, drawn with the shape of their path. */
  runs?: ReportRun[];
  firstName?: string;
  /** Meal id -> where its photo is on this phone. */
  photos: Record<string, string>;
  /**
   * On the report page in the app, a logged meal and a tracked run can be tapped to open
   * them. Each logged meal then has a row of its own. Left out where the card is only a picture.
   */
  onMeal?: (mealId: string) => void;
  onRun?: (run: ReportRun) => void;
  /** Square corners: for the community feed, where posts run from edge to edge. */
  square?: boolean;
}

/** A part of the card that opens something when there is something to open, and is plain otherwise. */
function Tappable({ onPress, label, style, children }: { onPress?: () => void; label: string; style: ViewProps['style']; children: React.ReactNode }) {
  if (!onPress) return <View style={style}>{children}</View>;
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={onPress} style={({ pressed }) => [style, pressed && { opacity: 0.6 }]}>
      {children}
      <Ionicons name="chevron-forward" size={16} color={P.faint} />
    </Pressable>
  );
}

const share = (value: number, goal: number) => (goal > 0 ? Math.max(0, Math.min(1, value / goal)) : 0);

function Bar({ progress, color }: { progress: number; color: string }) {
  return (
    <View style={styles.bar}>
      <View style={[styles.barFill, { width: `${Math.round(progress * 100)}%`, backgroundColor: color }]} />
    </View>
  );
}

function SectionTitle({ title, note }: { title: string; note?: string }) {
  return (
    <View style={styles.sectionTitle}>
      <T v="caption" style={styles.sectionLabel}>
        {title.toUpperCase()}
      </T>
      {!!note && (
        <T v="caption" num style={{ color: P.muted }}>
          {note}
        </T>
      )}
    </View>
  );
}

const KIND_ICON: Record<InsightKind, Icon> = {
  calories: 'flame',
  protein: 'barbell',
  water: 'water',
  sugar: 'ice-cream',
  fiber: 'leaf',
  sodium: 'alert-circle',
  activity: 'walk',
  streak: 'calendar',
  logging: 'create',
  fasting: 'moon',
};

/** One of the three lists of the report: a coloured heading and a few short lines. */
function InsightList({ title, icon, items, color, soft }: { title: string; icon: Icon; items: Insight[]; color: string; soft: string }) {
  if (items.length === 0) return null;
  return (
    <View style={[styles.insights, { backgroundColor: soft }]}>
      <View style={styles.insightsHead}>
        <Ionicons name={icon} size={16} color={color} />
        <T v="caption" style={[styles.sectionLabel, { color }]}>
          {title.toUpperCase()}
        </T>
      </View>
      {items.map(item => (
        <View key={item.kind + item.text} style={styles.insight}>
          <View style={styles.insightIcon}>
            <Ionicons name={KIND_ICON[item.kind]} size={14} color={color} />
          </View>
          <T v="small" style={styles.insightText}>
            {item.text}
          </T>
        </View>
      ))}
    </View>
  );
}

/** One line beside the ring: "2,000 goal". */
function HeroStat({ icon, value, label, color = P.onBrand }: { icon: Icon; value: string; label: string; color?: string }) {
  return (
    <View style={styles.heroStat}>
      <View style={styles.heroStatIcon}>
        <Ionicons name={icon} size={14} color={color} />
      </View>
      <View>
        <T v="h2" num style={{ color, lineHeight: 22 }}>
          {value}
        </T>
        <T v="caption" style={{ color: P.onBrandSoft }}>
          {label}
        </T>
      </View>
    </View>
  );
}

/** A day as a one-page report, drawn to be sent as a picture. */
export const DayReportCard = React.forwardRef<View, Props>(function DayReportCard({ day, insights, activities = [], runs = [], firstName, photos, onMeal, onRun, square }, ref) {
  const { totals, targets } = day;
  const eaten = totals.caloriesKcal;
  const burned = day.exercise?.burnedKcal ?? 0;
  const steps = day.exercise?.steps ?? 0;
  const minutes = day.exercise?.minutes ?? 0;
  const waterMl = day.water?.totalMl ?? 0;
  const waterGoalMl = day.water?.goalMl ?? 0;
  const empty = day.meals.length === 0;
  // The green top is drawn to its measured size: sized as "100%" it can stop short of the edges on Android.
  const [hero, setHero] = useState<{ w: number; h: number } | null>(null);

  // What is left already counts the calories burned.
  const left = day.remaining ? day.remaining.caloriesKcal : null;
  const over = left != null && left < 0;
  const r = (RING - RING_STROKE) / 2;
  const around = 2 * Math.PI * r;
  const ringProgress = targets ? share(eaten, targets.caloriesKcal) : 0;

  const wins: { icon: Icon; text: string }[] = [];
  if (targets && !empty && !over && eaten >= targets.caloriesKcal * 0.8) wins.push({ icon: 'checkmark-circle', text: 'Calories on target' });
  if (targets && targets.proteinG > 0 && totals.proteinG >= targets.proteinG) wins.push({ icon: 'barbell', text: 'Protein goal hit' });
  if (day.water?.goalMet && waterMl > 0) wins.push({ icon: 'water', text: 'Water goal hit' });

  const macros = [
    { label: 'Protein', value: totals.proteinG, goal: targets?.proteinG, color: P.protein },
    { label: 'Carbs', value: totals.carbsG, goal: targets?.carbsG, color: P.carbs },
    { label: 'Fat', value: totals.fatG, goal: targets?.fatG, color: P.fat },
  ];
  const macroSum = totals.proteinG + totals.carbsG + totals.fatG;
  const fibre = totals.fiberG ?? 0;
  const fibreGoal = targets?.fiberG ?? 0;

  // Three small tiles stack their icon above the number; a tile on its own has room to put them side by side.
  const statCount = [steps, minutes].filter(v => v > 0).length;
  const statHead = statCount > 1 ? styles.statHeadStacked : styles.statHead;

  // As a picture the meals of one kind share a row. Where rows can be tapped, each logged meal has its own, since each opens separately.
  const mealGroups = MEAL_TYPES.flatMap(type => {
    const meals = day.meals.filter(m => m.mealType === type.value);
    if (meals.length === 0) return [];
    return onMeal ? meals.map(meal => ({ type, meals: [meal] })) : [{ type, meals }];
  });

  return (
    // collapsable={false} keeps this a real view on Android, so it can be captured.
    <View ref={ref} collapsable={false} style={[styles.card, square && styles.square]}>
      <View style={styles.hero} onLayout={e => setHero({ w: e.nativeEvent.layout.width, h: e.nativeEvent.layout.height })}>
        {hero && (
        <Svg width={hero.w} height={hero.h} style={styles.heroPage}>
          <Defs>
            <LinearGradient id="dayReportHero" x1="0" y1="0" x2="1" y2="1">
              <Stop offset="0" stopColor={P.brandDeep} />
              <Stop offset="1" stopColor={P.brand} />
            </LinearGradient>
          </Defs>
          <Rect width={hero.w} height={hero.h} fill="url(#dayReportHero)" />
          <Circle cx={hero.w * 0.96} cy={hero.h * 0.04} r={110} fill="#FFFFFF" opacity={0.06} />
          <Circle cx={hero.w * 0.04} cy={hero.h} r={80} fill="#FFFFFF" opacity={0.05} />
        </Svg>
        )}

        <View style={styles.heroTop}>
          <View style={styles.brandRow}>
            <Ionicons name="leaf" size={15} color={P.lime} />
            <T v="label" style={{ color: P.onBrand, letterSpacing: 0.3 }}>
              GetFit 360
            </T>
          </View>
          {day.streak > 1 && (
            <View style={styles.streak}>
              <Ionicons name="flame" size={14} color={P.amber} />
              <T v="label" num style={{ color: P.onBrand }}>
                {day.streak}-day streak
              </T>
            </View>
          )}
        </View>

        <T v="title" style={{ color: P.onBrand }} numberOfLines={1}>
          {firstName ? `${firstName}'s day` : 'My day'}
        </T>
        <T v="small" style={{ color: P.onBrandSoft }}>
          {longDate(day.date)}
        </T>

        {activities.length > 0 && (
          <View style={styles.badges}>
            {activities.slice(0, MAX_BADGES).map(a => (
              <View key={a.key} style={styles.badge}>
                <Ionicons name={activityIcon(a.key)} size={14} color={P.brandDeep} />
                <T v="caption" style={styles.badgeText} numberOfLines={1}>
                  {a.label}
                </T>
              </View>
            ))}
            {activities.length > MAX_BADGES && (
              <View style={styles.badge}>
                <T v="caption" style={styles.badgeText}>
                  +{activities.length - MAX_BADGES} more
                </T>
              </View>
            )}
          </View>
        )}

        <View style={styles.heroMain}>
          <View style={styles.ring}>
            <Svg width={RING} height={RING} style={styles.ringSvg}>
              <Circle cx={RING / 2} cy={RING / 2} r={r} stroke="rgba(255,255,255,0.18)" strokeWidth={RING_STROKE} fill="none" />
              {ringProgress > 0 && (
                <Circle
                  cx={RING / 2}
                  cy={RING / 2}
                  r={r}
                  stroke={over ? P.amber : P.lime}
                  strokeWidth={RING_STROKE}
                  strokeLinecap="round"
                  fill="none"
                  strokeDasharray={`${around} ${around}`}
                  strokeDashoffset={around * (1 - ringProgress)}
                />
              )}
            </Svg>
            <T num style={styles.ringNumber}>
              {fmt(eaten)}
            </T>
            <T v="caption" style={{ color: P.onBrandSoft }}>
              kcal eaten
            </T>
          </View>

          <View style={styles.heroStats}>
            {targets ? (
              <HeroStat icon="flag" value={fmt(targets.caloriesKcal)} label="kcal goal" />
            ) : (
              <HeroStat icon="restaurant" value={String(day.meals.length)} label={day.meals.length === 1 ? 'meal logged' : 'meals logged'} />
            )}
            {burned > 0 && <HeroStat icon="flame" value={fmt(burned)} label="kcal burned" />}
            {left != null && (
              <HeroStat
                icon={over ? 'trending-up' : 'sparkles'}
                value={fmt(Math.abs(left))}
                label={over ? 'kcal over' : 'kcal left'}
                color={over ? P.amber : P.lime}
              />
            )}
          </View>
        </View>

        {insights && (
          <View style={styles.verdict}>
            <Ionicons name={insights.status === 'met' ? 'trophy' : 'analytics'} size={18} color={insights.status === 'met' ? P.lime : P.amber} />
            <T v="label" style={styles.verdictText}>
              {insights.headline}
            </T>
            {insights.goalsTotal > 0 && (
              <View style={styles.score}>
                <T v="label" num style={{ color: P.brandDeep }}>
                  {insights.goalsHit}/{insights.goalsTotal}
                </T>
                <T style={styles.scoreLabel}>goals</T>
              </View>
            )}
          </View>
        )}

        {!insights && wins.length > 0 && (
          <View style={styles.wins}>
            {wins.map(w => (
              <View key={w.text} style={styles.win}>
                <Ionicons name={w.icon} size={13} color={P.lime} />
                <T v="caption" style={{ color: P.onBrand }}>
                  {w.text}
                </T>
              </View>
            ))}
          </View>
        )}
      </View>

      <View style={styles.body}>
        {insights && (
          <>
            <InsightList title="What went well" icon="thumbs-up" items={insights.good} color={P.brand} soft={P.brandSoft} />
            <InsightList title="What to work on" icon="alert-circle" items={insights.bad} color={P.warn} soft={P.warnSoft} />
            <InsightList
              title={insights.status === 'in_progress' ? 'Still to do today' : 'Plan for tomorrow'}
              icon="bulb"
              items={insights.tips}
              color={P.plan}
              soft={P.planSoft}
            />
          </>
        )}

        {macroSum > 0 && (
          <View style={[styles.tile, styles.macros]}>
            {macros.map(m => (
              <View key={m.label} style={styles.macro}>
                <View style={styles.macroLabel}>
                  <View style={[styles.dot, { backgroundColor: m.color }]} />
                  <T v="caption" style={{ color: P.muted }}>
                    {m.label}
                  </T>
                </View>
                <T v="strong" num style={{ color: P.ink }}>
                  {fmt(m.value)}
                  <T v="caption" num style={{ color: P.faint }}>
                    {m.goal ? ` / ${fmt(m.goal)} g` : ' g'}
                  </T>
                </T>
                <Bar progress={m.goal ? share(m.value, m.goal) : share(m.value, macroSum)} color={m.color} />
              </View>
            ))}
          </View>
        )}

        {/* Fibre has a line of its own under the macros, counted against its daily goal. */}
        {(macroSum > 0 || fibre > 0) && (
          <View style={[styles.tile, styles.water]}>
            <View style={styles.waterHead}>
              <View style={[styles.statIcon, { backgroundColor: P.brandSoft }]}>
                <Ionicons name="leaf" size={16} color={P.brand} />
              </View>
              <T v="label" style={{ flex: 1, color: P.ink }}>
                Fibre
              </T>
              <T v="h2" num style={{ color: P.brand, fontWeight: '700' }}>
                {fmt(fibre)} g
                {fibreGoal > 0 && (
                  <T v="label" num style={{ color: P.muted, fontWeight: '400' }}>
                    {' '}
                    of {fmt(fibreGoal)} g
                  </T>
                )}
              </T>
            </View>
            {fibreGoal > 0 && <Bar progress={share(fibre, fibreGoal)} color={P.brand} />}
          </View>
        )}

        {/* Water has a line of its own, so how much was drunk is plain to see, even when it was none. */}
        {(waterGoalMl > 0 || waterMl > 0) && (
          <View style={[styles.tile, styles.water]}>
            <View style={styles.waterHead}>
              <View style={[styles.statIcon, { backgroundColor: P.waterSoft }]}>
                <Ionicons name="water" size={16} color={P.water} />
              </View>
              <T v="label" style={{ flex: 1, color: P.ink }}>
                Water
              </T>
              <T v="h2" num style={{ color: P.water, fontWeight: '700' }}>
                {fmt(waterMl / 1000, 1)} L
                {waterGoalMl > 0 && (
                  <T v="label" num style={{ color: P.muted, fontWeight: '400' }}>
                    {' '}
                    of {fmt(waterGoalMl / 1000, 1)} L
                  </T>
                )}
              </T>
            </View>
            {waterGoalMl > 0 && <Bar progress={share(waterMl, waterGoalMl)} color={P.water} />}
            <T v="caption" num style={{ color: P.muted }}>
              {waterGoalMl <= 0
                ? 'No water goal set'
                : waterMl >= waterGoalMl
                  ? 'Goal reached'
                  : `${Math.round(share(waterMl, waterGoalMl) * 100)}% of the goal, ${fmt((waterGoalMl - waterMl) / 1000, 1)} L to go`}
            </T>
          </View>
        )}

        {(steps > 0 || minutes > 0) && (
          <View style={styles.tiles}>
            {steps > 0 && (
              <View style={[styles.tile, styles.stat]}>
                <View style={statHead}>
                  <View style={[styles.statIcon, { backgroundColor: P.brandSoft }]}>
                    <Ionicons name="footsteps" size={16} color={P.brand} />
                  </View>
                  <View>
                    <T v="strong" num style={{ color: P.ink }}>
                      {fmt(steps)}
                    </T>
                    <T v="caption" style={{ color: P.muted }}>
                      steps
                    </T>
                  </View>
                </View>
              </View>
            )}
            {minutes > 0 && (
              <View style={[styles.tile, styles.stat]}>
                <View style={statHead}>
                  <View style={[styles.statIcon, { backgroundColor: P.burnSoft }]}>
                    <Ionicons name="timer" size={16} color={P.burn} />
                  </View>
                  <View>
                    <T v="strong" num style={{ color: P.ink }}>
                      {formatMinutes(minutes)}
                    </T>
                    <T v="caption" style={{ color: P.muted }}>
                      active
                    </T>
                  </View>
                </View>
              </View>
            )}
          </View>
        )}

        {runs.slice(0, MAX_RUNS).map((run, i) => {
          const scale = (PATH_BOX - PATH_PAD * 2) / 100;
          const at = ([x, y]: [number, number]) => ({ x: PATH_PAD + x * scale, y: PATH_PAD + y * scale });
          const first = run.path[0]?.[0];
          const lastLine = run.path[run.path.length - 1];
          const last = lastLine?.[lastLine.length - 1];
          const pace = paceText(run.kind, run.distanceM, run.durationS);
          const kindInfo = KINDS[run.kind] ?? KINDS.run;
          // Measured extras; top speed and the highest point only for runs and rides.
          const extras = [
            kindInfo.steps && run.steps ? `${fmt(run.steps)} steps` : null,
            run.elevationGainM ? `${fmt(run.elevationGainM)} m climbed` : null,
            kindInfo.peaks && run.maxSpeedKmh != null ? `max ${run.maxSpeedKmh.toFixed(1)} km/h` : null,
            kindInfo.peaks && run.maxElevationM != null ? `highest ${fmt(run.maxElevationM)} m` : null,
          ].filter(Boolean);
          return (
            <Tappable key={i} onPress={onRun && run.id ? () => onRun(run) : undefined} label={`${run.title}. Open this ${kindInfo.noun}`} style={[styles.tile, styles.run]}>
              <View style={styles.path}>
                <Svg width={PATH_BOX} height={PATH_BOX}>
                  {run.path.map((line, n) => (
                    <Path
                      key={n}
                      d={line.map((p, k) => `${k ? 'L' : 'M'}${at(p).x.toFixed(1)} ${at(p).y.toFixed(1)}`).join(' ')}
                      stroke={P.brand}
                      strokeWidth={3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      fill="none"
                    />
                  ))}
                  {/* A green dot where it began and a flag where it ended, so the two ends are not mistaken for each other. */}
                  {first && <Circle cx={at(first).x} cy={at(first).y} r={5} fill={START_COLOR} stroke={P.tile} strokeWidth={2} />}
                  {last && (
                    <>
                      <Path d={`M${at(last).x} ${at(last).y} V${at(last).y - 14}`} stroke={P.ink} strokeWidth={1.8} strokeLinecap="round" />
                      <Path d={`M${at(last).x} ${at(last).y - 14} L${at(last).x + 9} ${at(last).y - 10.5} L${at(last).x} ${at(last).y - 7} Z`} fill={FINISH_COLOR} />
                      <Circle cx={at(last).x} cy={at(last).y} r={2.5} fill={P.ink} />
                    </>
                  )}
                </Svg>
                <View style={styles.pathKind}>
                  <MaterialCommunityIcons name={kindInfo.icon} size={14} color={P.brandDeep} />
                </View>
              </View>
              <View style={styles.rowText}>
                <T v="caption" style={[styles.sectionLabel, { color: P.brand }]}>
                  {`${kindInfo.noun.toUpperCase()} TRACKED`}
                </T>
                <T v="label" style={{ color: P.ink, fontSize: 15, lineHeight: 20 }} numberOfLines={1}>
                  {run.title}
                </T>
                <T v="h2" num style={{ color: P.ink, fontWeight: '700' }}>
                  {(run.distanceM / 1000).toFixed(2)} km
                </T>
                <T v="caption" num style={{ color: P.muted }}>
                  {[`${fmt(Math.max(1, Math.round(run.durationS / 60)))} min`, pace, `${fmt(run.caloriesKcal)} kcal`].filter(Boolean).join(' · ')}
                </T>
                {extras.length > 0 && (
                  <T v="caption" num style={{ color: P.muted }}>
                    {extras.join(' · ')}
                  </T>
                )}
              </View>
            </Tappable>
          );
        })}

        <View>
          <SectionTitle
            title="Food"
            note={empty ? undefined : `${day.meals.length} ${day.meals.length === 1 ? 'meal' : 'meals'} · ${fmt(eaten)} kcal`}
          />
          <View style={styles.tile}>
            {empty ? (
              <View style={styles.empty}>
                <Ionicons name="restaurant-outline" size={22} color={P.faint} />
                <T v="small" center style={{ color: P.muted }}>
                  Nothing logged on this day yet.
                </T>
              </View>
            ) : (
              mealGroups.map(({ type, meals }, i) => {
                const photo = meals.find(m => photos[m.id]);
                // A meal saved without its foods still has a title to show.
                const foods = meals.flatMap(m => (m.items.length ? m.items.map(it => it.name) : m.title ? [m.title] : []));
                return (
                  <Tappable
                    key={`${type.value}/${meals[0].id}`}
                    onPress={onMeal ? () => onMeal(meals[0].id) : undefined}
                    label={`${type.label}: ${foods.join(', ')}. Open this meal`}
                    style={[styles.row, i > 0 && styles.rowLine]}
                  >
                    {photo ? (
                      <Image source={{ uri: photos[photo.id] }} style={styles.photo} resizeMode="cover" />
                    ) : (
                      <View style={[styles.photo, styles.photoIcon]}>
                        <Ionicons name={type.icon} size={20} color={P.brand} />
                      </View>
                    )}
                    <View style={styles.rowText}>
                      <T v="label" style={{ color: P.ink }}>
                        {type.label}
                      </T>
                      {/* Everything that was logged, however long the list: it is the record of the day. */}
                      <T v="caption" style={{ color: P.muted }}>
                        {foods.join(', ')}
                      </T>
                    </View>
                    <T v="label" num style={{ color: P.ink }}>
                      {fmt(meals.reduce((s, m) => s + m.totals.caloriesKcal, 0))}
                      <T v="caption" style={{ color: P.faint }}>
                        {' '}
                        kcal
                      </T>
                    </T>
                  </Tappable>
                );
              })
            )}
          </View>
        </View>

        {insights && (
          // A plain green block that takes its height from the words. It used to be a
          // gradient drawn to "100%" of a box whose height came from the text, which Android
          // measured before the text had wrapped: the green stopped short and the last line
          // of the message ran out of it.
          <View style={styles.cheer}>
            <View style={styles.cheerIcon}>
              <Ionicons name="heart" size={18} color={P.lime} />
            </View>
            <T style={styles.cheerText}>{insights.motivation}</T>
          </View>
        )}

        <View style={styles.footer}>
          <Image source={require('../../assets/icon.png')} style={styles.footerLogo} />
          <T v="caption" style={{ color: P.muted }}>
            Tracked with{' '}
            <T v="caption" style={{ color: P.brand, fontWeight: '700' }}>
              GetFit 360
            </T>
          </T>
        </View>
      </View>
    </View>
  );
});

const styles = StyleSheet.create({
  card: { borderRadius: radius.lg, overflow: 'hidden', backgroundColor: P.paper },
  square: { borderRadius: 0 },
  hero: { padding: 20, paddingBottom: 22, backgroundColor: P.brand, overflow: 'hidden' },
  heroPage: { position: 'absolute', left: 0, top: 0 },
  heroTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 28, marginBottom: 12 },
  brandRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  streak: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 28,
    paddingHorizontal: 10,
    borderRadius: 14,
    backgroundColor: P.glass,
  },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 13, backgroundColor: P.lime },
  badgeText: { color: P.brandDeep, fontWeight: '700', maxWidth: 130 },
  heroMain: { flexDirection: 'row', alignItems: 'center', gap: 22, marginTop: 18 },
  ring: { width: RING, height: RING, alignItems: 'center', justifyContent: 'center' },
  ringSvg: { position: 'absolute', transform: [{ rotate: '-90deg' }] },
  ringNumber: { color: P.onBrand, fontSize: 28, lineHeight: 32, fontWeight: '700', letterSpacing: -0.6 },
  heroStats: { flex: 1, gap: 10 },
  heroStat: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  heroStatIcon: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: P.glass },
  wins: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 18 },
  win: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingHorizontal: 10,
    borderRadius: 13,
    backgroundColor: P.glass,
  },
  verdict: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 18,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: radius.md,
    backgroundColor: P.glass,
  },
  verdictText: { flex: 1, color: P.onBrand, lineHeight: 18 },
  score: { alignItems: 'center', paddingVertical: 4, paddingHorizontal: 10, borderRadius: 12, backgroundColor: P.lime },
  scoreLabel: { color: P.brandDeep, fontSize: 10, lineHeight: 12, fontWeight: '600' },
  body: { padding: 14, gap: 12 },
  insights: { borderRadius: radius.md, padding: 14, gap: 9 },
  insightsHead: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 1 },
  insight: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  insightIcon: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: P.tile },
  insightText: { flex: 1, color: P.ink, lineHeight: 19 },
  cheer: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 16, paddingHorizontal: 14, borderRadius: radius.md, backgroundColor: P.brandDeep },
  cheerIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: P.glass },
  // Sized here in full, not through a text style, so the line height always matches the letters.
  cheerText: { flex: 1, flexShrink: 1, color: P.onBrand, fontSize: 15, lineHeight: 22, fontWeight: '600', paddingTop: 5 },
  footerLogo: { width: 16, height: 16, borderRadius: 4 },
  pathKind: { position: 'absolute', left: 5, bottom: 5, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: P.lime },
  tile: { backgroundColor: P.tile, borderRadius: radius.md, borderWidth: 1, borderColor: P.line, paddingHorizontal: 14 },
  macros: { flexDirection: 'row', gap: 14, paddingVertical: 14 },
  macro: { flex: 1, gap: 4 },
  macroLabel: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  bar: { height: 6, borderRadius: 3, backgroundColor: P.track, overflow: 'hidden', marginTop: 4 },
  barFill: { height: 6, borderRadius: 3 },
  water: { paddingVertical: 12, gap: 6 },
  waterHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  run: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, paddingHorizontal: 12 },
  path: { width: PATH_BOX, height: PATH_BOX, borderRadius: 12, backgroundColor: P.brandSoft },
  tiles: { flexDirection: 'row', gap: 10 },
  stat: { flex: 1, paddingVertical: 12, paddingHorizontal: 10, gap: 4 },
  statHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  statHeadStacked: { gap: 6 },
  statIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  sectionTitle: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4, marginBottom: 6 },
  sectionLabel: { color: P.muted, fontWeight: '700', letterSpacing: 1 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10 },
  rowLine: { borderTopWidth: 1, borderTopColor: P.line },
  rowText: { flex: 1, gap: 1 },
  photo: { width: 48, height: 48, borderRadius: 12 },
  photoIcon: { alignItems: 'center', justifyContent: 'center', backgroundColor: P.brandSoft },
  empty: { alignItems: 'center', gap: 6, paddingVertical: 22 },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, paddingTop: 2, paddingBottom: 4 },
});
