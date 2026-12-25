import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientOverview as Overview } from '@/api/dietitianTypes';
import type { ProgressDay } from '@/api/types';
import { tap } from '@/components/Button';
import { T } from '@/components/T';
import { Card } from '@/components/ui';
import { addDays, ageOn, shortDate, today } from '@/lib/dates';
import { ALLERGEN_OPTIONS, CONDITION_OPTIONS } from '@/lib/health';
import { ACTIVITY_LEVELS, DIETS, GOAL_TYPES, SEXES } from '@/lib/meals';
import { fmt, formatHeight, kgToDisplay, weightUnit } from '@/lib/units';
import { radius, useTheme } from '@/theme';
import { isQuiet } from './clientStatus';

type Icon = keyof typeof Ionicons.glyphMap;
export type ClientTab = 'overview' | 'diary' | 'progress' | 'plans' | 'notes';

/** A weigh-in older than this is worth asking for. */
const WEIGH_IN_DAYS = 14;

/**
 * A week of the client's days, in the numbers a dietitian compares. Food averages are over the
 * days something was eaten (a fast day would pull them towards nothing). The client's `today` is
 * left out of the averages while it is going, unless it is the only day there is.
 */
function weekOf(days: ProgressDay[], today: string) {
  const logged = days.filter(d => d.logged);
  const finished = (list: ProgressDay[]) => (list.some(d => d.date !== today) ? list.filter(d => d.date !== today) : list);
  // A logged day with no fast had food; a fast day counts only if something was eaten anyway.
  const eaten = finished(logged.filter(d => !d.fast || d.caloriesKcal > 0));
  const average = (pick: (d: ProgressDay) => number) => (eaten.length > 0 ? eaten.reduce((s, d) => s + pick(d), 0) / eaten.length : null);
  const waterDays = finished(days);
  return {
    daysLogged: logged.length,
    kcal: average(d => d.caloriesKcal),
    protein: average(d => d.proteinG),
    waterL: waterDays.length > 0 ? waterDays.reduce((s, d) => s + d.waterMl, 0) / waterDays.length / 1000 : null,
  };
}

type Tone = 'danger' | 'warn' | 'info';
interface Flag {
  key: string;
  tone: Tone;
  icon: Icon;
  text: string;
  onPress?: () => void;
}

/**
 * The first tab of a client's page, in the order a dietitian reads it: what needs her
 * attention, what every plan must work around (allergies, health levels, diet, body), today
 * against the targets, the four numbers that matter, this week against the last, and her own
 * notes. Each part leads to the tab with the rest of it.
 */
export const ClientOverview = React.memo(function ClientOverview({
  overview,
  name,
  onTab,
  onMessage,
}: {
  overview: Overview;
  /** The client's first name, for the wording. */
  name: string;
  onTab: (tab: ClientTab) => void;
  onMessage: () => void;
}) {
  const { c } = useTheme();
  const { client, profile, goal, weights, progress, adherence } = overview;
  const units = profile.unitSystem;
  const now = client.today;

  const thisWeek = weekOf(progress.days.slice(-7), now.date);
  const lastWeek = progress.days.length >= 14 ? weekOf(progress.days.slice(-14, -7), now.date) : null;

  const latest = weights.length > 0 ? weights[weights.length - 1] : null;
  const first = weights.length > 0 ? weights[0] : null;
  const change = latest && first && weights.length > 1 ? latest.weightKg - first.weightKg : null;
  const toGo = latest && goal?.targetWeightKg != null ? goal.targetWeightKg - latest.weightKg : null;
  const bmi = latest && profile.heightCm ? latest.weightKg / (profile.heightCm / 100) ** 2 : null;
  const goalMeta = goal ? GOAL_TYPES.find(g => g.value === goal.goalType) : undefined;
  const waterGoalMl = now.waterGoalMl || progress.waterGoalMl;
  const share = adherence.mealsPlanned > 0 ? adherence.mealsFollowed / adherence.mealsPlanned : null;

  // What needs a word, most pressing first. Today is still being lived, so only whole weeks count.
  const flags: Flag[] = [];
  if (client.unreadMessages > 0) {
    flags.push({
      key: 'unread',
      tone: 'info',
      icon: 'chatbubble-ellipses',
      text: `${client.unreadMessages} unread ${client.unreadMessages === 1 ? 'message' : 'messages'} from ${name}`,
      onPress: onMessage,
    });
  }
  if (isQuiet(client)) {
    flags.push({
      key: 'quiet',
      tone: 'danger',
      icon: 'alert-circle',
      text: client.lastLoggedOn ? `Has not logged a meal since ${shortDate(client.lastLoggedOn)}` : 'Has never logged a meal',
      onPress: onMessage,
    });
  }
  if (client.onboarded && !goal)
    flags.push({ key: 'goal', tone: 'warn', icon: 'flag-outline', text: 'No goal set yet', onPress: () => onTab('progress') });
  if (goal && thisWeek.kcal !== null && thisWeek.daysLogged >= 3) {
    const off = thisWeek.kcal / goal.caloriesKcal - 1;
    if (Math.abs(off) >= 0.15) {
      flags.push({
        key: 'kcal',
        tone: 'warn',
        icon: 'flame',
        text: `Eating about ${Math.round(Math.abs(off) * 100)}% ${off > 0 ? 'over' : 'under'} the calorie goal this week (${fmt(thisWeek.kcal)} of ${fmt(goal.caloriesKcal)} kcal)`,
        onPress: () => onTab('progress'),
      });
    }
  }
  if (goal && goal.proteinG > 0 && thisWeek.protein !== null && thisWeek.daysLogged >= 3 && thisWeek.protein < goal.proteinG * 0.8) {
    flags.push({
      key: 'protein',
      tone: 'warn',
      icon: 'barbell',
      text: `Protein is low this week: ${fmt(thisWeek.protein)} of ${fmt(goal.proteinG)} g a day`,
      onPress: () => onTab('progress'),
    });
  }
  if (waterGoalMl > 0 && thisWeek.waterL !== null && thisWeek.daysLogged >= 3 && thisWeek.waterL * 1000 < waterGoalMl * 0.7) {
    flags.push({
      key: 'water',
      tone: 'warn',
      icon: 'water',
      text: `Drinking little water: ${fmt(thisWeek.waterL, 1)} of ${fmt(waterGoalMl / 1000, 1)} L a day`,
      onPress: () => onTab('progress'),
    });
  }
  if (adherence.plan && share !== null && adherence.days.length >= 3 && share < 0.5) {
    flags.push({
      key: 'plan',
      tone: 'warn',
      icon: 'restaurant',
      text: `Following ${adherence.plan.name} for only ${Math.round(share * 100)}% of planned meals`,
      onPress: () => onTab('plans'),
    });
  }
  if (client.onboarded && (!latest || latest.loggedOn < addDays(today(), -WEIGH_IN_DAYS))) {
    flags.push({
      key: 'weight',
      tone: 'info',
      icon: 'scale-outline',
      text: latest ? `Last weigh-in was on ${shortDate(latest.loggedOn)}` : 'No weigh-in in the last 90 days',
      onPress: () => onTab('progress'),
    });
  }

  // Four short facts to a line; activity, with its longer words, on a half line.
  const facts: { label: string; value: string; wide?: boolean }[] = [
    { label: 'Age', value: profile.dateOfBirth ? `${ageOn(profile.dateOfBirth)}` : '–' },
    { label: 'Sex', value: SEXES.find(x => x.value === profile.sex)?.label ?? '–' },
    { label: 'Height', value: profile.heightCm ? formatHeight(profile.heightCm, units) : '–' },
    { label: 'BMI', value: bmi !== null ? fmt(bmi, 1) : '–' },
    { label: 'Activity', value: ACTIVITY_LEVELS.find(a => a.value === profile.activityLevel)?.label ?? '–', wide: true },
  ];

  // What every plan must work around: allergies first, then any health level that is not normal, then the diet.
  // Older servers do not send the first two, and then nothing is said about them.
  const healthKnown = profile.allergies !== undefined;
  const allergies = ALLERGEN_OPTIONS.filter(a => profile.allergies?.includes(a.value));
  const levels = CONDITION_OPTIONS.flatMap(o => {
    const level = profile.healthConditions?.[o.value];
    return level === 'high' || level === 'low' ? [{ ...o, level }] : [];
  });
  const diet = DIETS.find(d => d.value === profile.dietPreference);
  const dietShown = !!diet && diet.value !== 'no_preference';

  return (
    <>
      {client.onboarded &&
        (flags.length > 0 ? (
          <Card style={{ gap: 4, paddingVertical: 10 }}>
            <T v="caption" color="textFaint" style={styles.label}>
              NEEDS YOUR ATTENTION
            </T>
            {flags.map((f, i) => (
              <FlagRow key={f.key} flag={f} last={i === flags.length - 1} />
            ))}
          </Card>
        ) : (
          <View style={[styles.onTrack, { backgroundColor: c.brandSoft }]}>
            <Ionicons name="checkmark-circle" size={20} color={c.brand} />
            <T v="small" color="brand" style={{ flex: 1 }}>
              Nothing needs your attention right now.
            </T>
          </View>
        ))}

      {client.onboarded && (
        <Card style={{ gap: 12 }}>
          <T v="caption" color="textFaint" style={styles.label}>
            HEALTH & DIET
          </T>
          {(allergies.length > 0 || levels.length > 0 || dietShown) && (
            <View style={styles.chips}>
              {allergies.map(a => (
                <View key={a.value} style={[styles.chip, { backgroundColor: c.dangerSoft }]}>
                  <T v="caption">{a.emoji}</T>
                  <T v="caption" style={{ color: c.danger, fontWeight: '700' }}>
                    {a.label} allergy
                  </T>
                </View>
              ))}
              {levels.map(l => (
                <View key={l.value} style={[styles.chip, { backgroundColor: c.gradeCSoft }]}>
                  <T v="caption">{l.emoji}</T>
                  <T v="caption" style={{ color: c.gradeC, fontWeight: '700' }}>
                    {l.level === 'high' ? 'High' : 'Low'} {l.label.toLowerCase()}
                  </T>
                </View>
              ))}
              {dietShown && (
                <View style={[styles.chip, { backgroundColor: c.brandSoft }]}>
                  <T v="caption" color="brand" style={{ fontWeight: '700' }}>
                    {diet.label}
                  </T>
                </View>
              )}
            </View>
          )}
          {healthKnown && allergies.length === 0 && levels.length === 0 && (
            <T v="small" color="textMuted">
              {name} has not reported any food allergy or health condition.
            </T>
          )}
          <View style={[styles.facts, { borderTopColor: c.border }]}>
            {facts.map(f => (
              <View key={f.label} style={[styles.fact, { width: f.wide ? '50%' : '25%' }]}>
                <T v="caption" color="textMuted">
                  {f.label}
                </T>
                <T v="strong" num numberOfLines={1}>
                  {f.value}
                </T>
              </View>
            ))}
          </View>
        </Card>
      )}

      {client.onboarded && (
        <Card style={{ gap: 12 }} onPress={() => onTab('diary')}>
          <View style={styles.head}>
            <T v="caption" color="textFaint" style={[styles.label, { flex: 1 }]}>
              TODAY SO FAR
            </T>
            <T v="caption" color="textMuted" num>
              {now.mealsLogged} {now.mealsLogged === 1 ? 'meal' : 'meals'} logged
            </T>
            <Ionicons name="chevron-forward" size={14} color={c.textFaint} />
          </View>
          <Meter label="Calories" value={now.caloriesKcal} target={now.targetKcal} unit="kcal" color={c.calories} overIsBad />
          <Meter label="Protein" value={now.proteinG} target={goal?.proteinG || null} unit="g" color={c.protein} />
          <Meter label="Water" value={now.waterMl / 1000} target={waterGoalMl > 0 ? waterGoalMl / 1000 : null} unit="L" dp={1} color={c.carbs} />
        </Card>
      )}

      <View style={styles.tiles}>
        <Tile
          icon="scale-outline"
          label="Weight"
          value={latest ? `${kgToDisplay(latest.weightKg, units)}` : '–'}
          unit={latest ? weightUnit(units) : ''}
          note={
            !latest
              ? 'Not logged'
              : toGo !== null
                ? Math.abs(toGo) < 0.05
                  ? 'Target reached'
                  : `${Math.abs(kgToDisplay(toGo, units))} ${weightUnit(units)} to ${toGo < 0 ? 'lose' : 'gain'}`
                : change !== null
                  ? `${change > 0 ? '+' : change < 0 ? '−' : ''}${Math.abs(kgToDisplay(change, units))} ${weightUnit(units)} in 90 days`
                  : shortDate(latest.loggedOn)
          }
          onPress={() => onTab('progress')}
        />
        <Tile
          icon={goalMeta?.icon ?? 'flag-outline'}
          label={goalMeta?.label ?? 'Goal'}
          value={goal ? fmt(goal.caloriesKcal) : '–'}
          unit={goal ? 'kcal' : ''}
          note={goal ? `${fmt(goal.proteinG)} g protein a day` : 'No goal yet'}
          onPress={() => onTab('progress')}
        />
      </View>
      <View style={styles.tiles}>
        <Tile
          icon="calendar-outline"
          label="Logged this week"
          value={String(client.daysLoggedThisWeek)}
          unit="of 7"
          note={client.streak > 0 ? `${client.streak}-day streak` : 'No streak'}
          onPress={() => onTab('diary')}
        />
        <Tile
          icon="restaurant-outline"
          label="Meal plan"
          value={share !== null ? `${Math.round(share * 100)}%` : '–'}
          unit={share !== null ? 'followed' : ''}
          note={client.plan?.name ?? 'Not on a plan'}
          onPress={() => onTab('plans')}
        />
      </View>

      {lastWeek && (
        <Card style={{ gap: 2, paddingVertical: 10 }}>
          <View style={styles.compareHead}>
            <T v="caption" color="textFaint" style={[styles.label, { flex: 1 }]}>
              THIS WEEK
            </T>
            <T v="caption" color="textFaint" style={[styles.label, styles.compareWas]}>
              WEEK BEFORE
            </T>
          </View>
          <Compare label="Days logged" now={thisWeek.daysLogged} was={lastWeek.daysLogged} unit="of 7" />
          <Compare label="Calories a day" now={thisWeek.kcal} was={lastWeek.kcal} unit="kcal" target={goal?.caloriesKcal} />
          <Compare label="Protein a day" now={thisWeek.protein} was={lastWeek.protein} unit="g" target={goal?.proteinG} />
          <Compare label="Water a day" now={thisWeek.waterL} was={lastWeek.waterL} unit="L" dp={1} last />
        </Card>
      )}

      <Card style={{ gap: 8 }} onPress={() => onTab('notes')}>
        <View style={styles.head}>
          <Ionicons name="lock-closed" size={14} color={c.textFaint} />
          <T v="caption" color="textFaint" style={[styles.label, { flex: 1 }]}>
            YOUR NOTES
          </T>
          <T v="caption" color="brand">
            {client.notes?.trim() ? 'Edit' : 'Add'}
          </T>
        </View>
        <T v="small" color={client.notes?.trim() ? 'text' : 'textMuted'} numberOfLines={5}>
          {client.notes?.trim() || `Allergies, medical history, what you agreed at the last session… Only you see these.`}
        </T>
      </Card>
    </>
  );
});

function FlagRow({ flag, last }: { flag: Flag; last: boolean }) {
  const { c } = useTheme();
  const color = flag.tone === 'danger' ? c.danger : flag.tone === 'warn' ? c.gradeC : c.brand;
  const soft = flag.tone === 'danger' ? c.dangerSoft : flag.tone === 'warn' ? c.gradeCSoft : c.brandSoft;
  return (
    <Pressable
      accessibilityRole={flag.onPress ? 'button' : undefined}
      disabled={!flag.onPress}
      onPress={() => {
        tap();
        flag.onPress?.();
      }}
      style={({ pressed }) => [
        styles.flag,
        !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
        pressed && { opacity: 0.6 },
      ]}
    >
      <View style={[styles.flagIcon, { backgroundColor: soft }]}>
        <Ionicons name={flag.icon} size={16} color={color} />
      </View>
      <T v="small" style={{ flex: 1 }}>
        {flag.text}
      </T>
      {flag.onPress && <Ionicons name="chevron-forward" size={14} color={c.textFaint} />}
    </Pressable>
  );
}

/** One of today's numbers against its target, as a bar. */
function Meter({ label, value, target, unit, color, dp = 0, overIsBad }: {
  label: string;
  value: number;
  target: number | null;
  unit: string;
  color: string;
  dp?: number;
  overIsBad?: boolean;
}) {
  const { c } = useTheme();
  const share = target ? Math.min(1, value / target) : 0;
  const over = !!target && overIsBad && value > target;
  return (
    <View style={{ gap: 5 }} accessible accessibilityLabel={`${label}: ${fmt(value, dp)}${target ? ` of ${fmt(target, dp)}` : ''} ${unit}`}>
      <View style={styles.head}>
        <T v="small" style={{ flex: 1 }}>
          {label}
        </T>
        <T v="label" num style={over ? { color: c.danger } : undefined}>
          {fmt(value, dp)}
          <T v="caption" color="textMuted" num>
            {target ? ` / ${fmt(target, dp)} ${unit}` : ` ${unit}`}
          </T>
        </T>
      </View>
      <View style={[styles.track, { backgroundColor: c.track }]}>
        <View style={[styles.fill, { width: `${Math.round(share * 100)}%`, backgroundColor: over ? c.danger : color }]} />
      </View>
    </View>
  );
}

/** One of the four numbers that matter most, two side by side. Leads to the tab with the rest. */
function Tile({ icon, label, value, unit, note, onPress }: { icon: Icon; label: string; value: string; unit: string; note: string; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value} ${unit}, ${note}`}
      onPress={() => {
        tap();
        onPress();
      }}
      style={({ pressed }) => [styles.tile, { backgroundColor: c.surface, opacity: pressed ? 0.7 : 1 }]}
    >
      <View style={styles.head}>
        <Ionicons name={icon} size={15} color={c.brand} />
        <T v="caption" color="textMuted" numberOfLines={1} style={{ flex: 1 }}>
          {label}
        </T>
      </View>
      <T v="title" num numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {value}
        {!!unit && (
          <T v="small" color="textMuted" num>
            {' '}
            {unit}
          </T>
        )}
      </T>
      <T v="caption" color="textMuted" num numberOfLines={1}>
        {note}
      </T>
    </Pressable>
  );
}

/** One number of the week beside the same number a week earlier, with an arrow for which way it went. */
function Compare({ label, now, was, unit, dp = 0, target, last }: {
  label: string;
  now: number | null;
  was: number | null;
  unit: string;
  dp?: number;
  target?: number | null;
  last?: boolean;
}) {
  const { c } = useTheme();
  const moved = now !== null && was !== null ? now - was : null;
  // A change too small to show in the rounded numbers is no change.
  const steady = moved === null || Math.abs(moved) < (dp > 0 ? 0.05 : 0.5);
  return (
    <View
      style={[styles.compare, !last && { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border }]}
      accessible
      accessibilityLabel={`${label}: ${now === null ? 'nothing logged' : `${fmt(now, dp)} ${unit}`}, the week before ${was === null ? 'nothing logged' : `${fmt(was, dp)} ${unit}`}`}
    >
      <View style={{ flex: 1 }}>
        <T v="small">{label}</T>
        {target != null && (
          <T v="caption" color="textFaint" num>
            Goal {fmt(target)} {unit}
          </T>
        )}
      </View>
      <View style={styles.compareNow}>
        <T v="strong" num>
          {now === null ? '–' : fmt(now, dp)}
          <T v="caption" color="textMuted" num>
            {' '}
            {unit}
          </T>
        </T>
        {!steady && <Ionicons name={moved > 0 ? 'arrow-up' : 'arrow-down'} size={13} color={c.textMuted} />}
      </View>
      <T v="small" color="textMuted" num style={styles.compareWas}>
        {was === null ? '–' : fmt(was, dp)}
      </T>
    </View>
  );
}

const styles = StyleSheet.create({
  label: { fontWeight: '700', letterSpacing: 1 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  onTrack: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 14, borderRadius: radius.md },
  flag: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  flagIcon: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  track: { height: 8, borderRadius: 4, overflow: 'hidden' },
  fill: { height: 8, borderRadius: 4 },
  tiles: { flexDirection: 'row', gap: 10 },
  tile: { flex: 1, gap: 4, padding: 14, borderRadius: radius.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingHorizontal: 10, borderRadius: 14 },
  facts: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 12 },
  fact: { gap: 1, paddingRight: 8 },
  compareHead: { flexDirection: 'row', alignItems: 'center', paddingBottom: 4 },
  compare: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10 },
  compareNow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  compareWas: { width: 84, textAlign: 'right' },
});
