import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { ClientPlan, PlanAdherence } from '@/api/dietitianTypes';
import { Button } from '@/components/Button';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, InlineError, Loading } from '@/components/ui';
import { useClientPlanActions, useClientPlans } from '@/hooks/dietitian';
import { confirm } from '@/lib/confirm';
import { shortDate } from '@/lib/dates';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';
import { LibraryPicker } from './LibraryPicker';

type Icon = keyof typeof Ionicons.glyphMap;
type Busy = 'use' | 'stop' | 'delete' | null;

/** What a plan gives on its first day, when the list came with the foods in it. */
function firstDayKcal(plan: ClientPlan): number | null {
  if (!plan.items || plan.items.length === 0) return null;
  return plan.items.filter(i => i.dayIndex === 1).reduce((s, i) => s + i.caloriesKcal, 0);
}

/**
 * The Plans tab of a client's page: every meal plan the client has, with the one they follow
 * first. The dietitian can make a plan for them, choose which one they follow, change or
 * delete one. The client sees each change in their own Meal plans at once.
 */
export const ClientPlans = React.memo(function ClientPlans({
  clientId,
  name,
  adherence,
}: {
  clientId: string;
  name: string;
  /** How closely the client followed their plan lately. */
  adherence?: PlanAdherence;
}) {
  const plans = useClientPlans(clientId);
  const [picking, setPicking] = useState(false);
  const { activate, deactivate, remove } = useClientPlanActions(clientId);
  const [error, setError] = useState<unknown>(null);
  const { mutate: activatePlan } = activate;
  const { mutate: deactivatePlan } = deactivate;
  const { mutate: removePlan } = remove;

  const { active, own, readyMade } = useMemo(() => {
    const all = plans.data ?? [];
    const rest = all.filter(p => !p.isActive);
    return {
      active: all.find(p => p.isActive) ?? null,
      // The ones she made come before the ones the client made for themselves.
      own: [...rest.filter(p => !p.isTemplate && p.fromDietitian), ...rest.filter(p => !p.isTemplate && !p.fromDietitian)],
      readyMade: rest.filter(p => p.isTemplate),
    };
  }, [plans.data]);

  const onOpen = useCallback(
    (plan: ClientPlan) => router.push({ pathname: '/dietitian/client/plan', params: { clientId, planId: plan.id, name } }),
    [clientId, name],
  );
  const onEdit = useCallback(
    (plan: ClientPlan) => router.push({ pathname: '/dietitian/plan', params: { clientId, planId: plan.id, name } }),
    [clientId, name],
  );
  const onUse = useCallback(
    (plan: ClientPlan) => {
      setError(null);
      activatePlan(plan.id, { onSuccess: () => toast(`${name} is now following ${plan.name}`), onError: setError });
    },
    [activatePlan, name],
  );
  const onStop = useCallback(() => {
    setError(null);
    deactivatePlan(undefined, { onSuccess: () => toast(`${name} is no longer following a plan`), onError: setError });
  }, [deactivatePlan, name]);
  const onDelete = useCallback(
    async (plan: ClientPlan) => {
      const yes = await confirm(
        `Delete ${plan.name}?`,
        `It is removed from ${name}'s meal plans too. Meals already logged from it stay in their diary.`,
        'Delete',
      );
      if (!yes) return;
      setError(null);
      removePlan(plan.id, { onSuccess: () => toast('Plan deleted'), onError: setError });
    },
    [removePlan, name],
  );

  /** What a plan's card is in the middle of, so only that card shows it. */
  const busyOf = (plan: ClientPlan): Busy =>
    activate.isPending && activate.variables === plan.id
      ? 'use'
      : deactivate.isPending && plan.isActive
        ? 'stop'
        : remove.isPending && remove.variables === plan.id
          ? 'delete'
          : null;

  const card = (plan: ClientPlan) => (
    <PlanCard key={plan.id} plan={plan} busy={busyOf(plan)} onOpen={onOpen} onEdit={onEdit} onUse={onUse} onStop={onStop} onDelete={onDelete} />
  );

  return (
    <>
      <View style={styles.actions}>
        <Button title="From my library" icon="send" small onPress={() => setPicking(true)} style={styles.main} />
        <Button
          title="Build a new plan"
          icon="add"
          variant="secondary"
          small
          onPress={() => router.push({ pathname: '/dietitian/plan', params: { clientId, name } })}
          style={styles.main}
        />
      </View>
      <T v="small" color="textMuted">
        A plan you send appears in {name}&apos;s Meal plans and in your chat at once. The plan they follow shows its foods as your recommendation when they log a meal.
      </T>

      {adherence?.plan && <Adherence adherence={adherence} name={name} />}
      {picking && <LibraryPicker clientId={clientId} name={name} onClose={() => setPicking(false)} />}

      <InlineError error={error} />

      {plans.isPending ? (
        <Loading shape="cards" />
      ) : plans.isError ? (
        <ErrorState error={plans.error} onRetry={() => plans.refetch()} placed />
      ) : (
        <>
          <T v="h2" style={styles.heading}>
            Following now
          </T>
          {active ? (
            card(active)
          ) : (
            <Card>
              <Empty
                icon="calendar-outline"
                title={`${name} is not following a plan`}
                hint={own.length + readyMade.length > 0 ? 'Pick one below with "Use this plan", or create a new one.' : 'Create one above to get them started.'}
              />
            </Card>
          )}

          {own.length > 0 && (
            <>
              <T v="h2" style={styles.heading}>
                {name}&apos;s other plans
              </T>
              {own.map(card)}
            </>
          )}

          {readyMade.length > 0 && (
            <>
              <T v="h2" style={styles.heading}>
                Ready-made
              </T>
              {readyMade.map(card)}
            </>
          )}
        </>
      )}
    </>
  );
});

interface CardProps {
  plan: ClientPlan;
  busy: Busy;
  onOpen: (plan: ClientPlan) => void;
  onEdit: (plan: ClientPlan) => void;
  onUse: (plan: ClientPlan) => void;
  onStop: () => void;
  onDelete: (plan: ClientPlan) => void;
}

/** One plan: what it is, and what can be done with it. The plan in use stands out. */
const PlanCard = React.memo(function PlanCard({ plan, busy, onOpen, onEdit, onUse, onStop, onDelete }: CardProps) {
  const { c } = useTheme();
  const kcal = firstDayKcal(plan);

  return (
    <View style={[styles.card, { backgroundColor: c.surface, borderColor: plan.isActive ? c.brand : 'transparent' }]}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Open ${plan.name}`}
        onPress={() => onOpen(plan)}
        style={({ pressed }) => [styles.top, pressed && { opacity: 0.6 }]}
      >
        <View style={[styles.icon, { backgroundColor: plan.isActive ? c.brand : c.brandSoft }]}>
          <Ionicons name={plan.isActive ? 'checkmark' : 'restaurant-outline'} size={20} color={plan.isActive ? c.onBrand : c.brand} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong" numberOfLines={2}>
            {plan.name}
          </T>
          <T v="caption" color="textMuted" num>
            {plan.durationDays > 1 ? `Repeats every ${plan.durationDays} days` : 'Same meals every day'}
            {kcal !== null ? ` · ${fmt(kcal)} kcal${plan.durationDays > 1 ? ' on day 1' : ' a day'}` : ''}
          </T>
        </View>
        <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
      </Pressable>

      {!!plan.description && (
        <T v="small" color="textMuted" numberOfLines={3}>
          {plan.description}
        </T>
      )}

      {(plan.isActive || plan.fromDietitian || plan.isTemplate) && (
        <View style={styles.tags}>
          {plan.isActive && <Tag text="In use" color={c.brand} soft={c.brandSoft} />}
          {plan.fromDietitian && <Tag text="From you" color={c.carbs} soft={c.surfaceAlt} />}
          {plan.isTemplate && <Tag text="Ready-made" color={c.textMuted} soft={c.surfaceAlt} />}
        </View>
      )}

      <View style={styles.actions}>
        {plan.isActive ? (
          <Button title="Stop using" variant="secondary" small loading={busy === 'stop'} onPress={onStop} style={styles.main} />
        ) : (
          <Button title="Use this plan" small loading={busy === 'use'} onPress={() => onUse(plan)} style={styles.main} />
        )}
        {/* A ready-made plan belongs to the app: it can be followed, not changed or deleted. */}
        {!plan.isTemplate && (
          <>
            <IconButton icon="create-outline" label={`Edit ${plan.name}`} color={c.brand} onPress={() => onEdit(plan)} />
            <IconButton icon="trash-outline" label={`Delete ${plan.name}`} color={c.danger} disabled={busy === 'delete'} onPress={() => onDelete(plan)} />
          </>
        )}
      </View>
    </View>
  );
});

/** The last days of the plan in use: how many of its meals the client logged from it, day by day. */
function Adherence({ adherence, name }: { adherence: PlanAdherence; name: string }) {
  const { c } = useTheme();
  const { mealsPlanned, mealsFollowed, days } = adherence;
  const share = mealsPlanned > 0 ? mealsFollowed / mealsPlanned : 0;
  const color = share >= 0.75 ? c.gradeA : share >= 0.4 ? c.gradeC : c.gradeE;
  return (
    <Card style={{ gap: 12 }}>
      <View style={styles.top}>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="caption" color="textMuted">
            Following the plan · {days.length === 1 ? 'today' : `last ${days.length} days`}
          </T>
          <T v="strong" num>
            {mealsFollowed} of {mealsPlanned} planned meals logged
          </T>
        </View>
        <T v="title" num style={{ color }}>
          {Math.round(share * 100)}%
        </T>
      </View>
      <View style={styles.days}>
        {days.map(day => {
          const full = day.mealsPlanned > 0 && day.mealsFollowed >= day.mealsPlanned;
          const some = day.mealsFollowed > 0;
          return (
            <View
              key={day.date}
              style={styles.day}
              accessible
              accessibilityLabel={`${shortDate(day.date)}: ${day.mealsFollowed} of ${day.mealsPlanned} planned meals logged`}
            >
              <View style={[styles.dayDot, { backgroundColor: full ? c.gradeA : some ? c.gradeCSoft : c.track }]}>
                <T v="caption" num style={{ color: full ? c.onGrade : some ? c.gradeC : c.textFaint, fontWeight: '700' }}>
                  {day.mealsFollowed}/{day.mealsPlanned}
                </T>
              </View>
              <T v="caption" color="textFaint" num>
                {shortDate(day.date).split(' ')[0]}
              </T>
            </View>
          );
        })}
      </View>
      <T v="caption" color="textFaint">
        A meal counts when {name} logs it from the plan. Something else eaten instead shows in their diary.
      </T>
    </Card>
  );
}

function Tag({ text, color, soft }: { text: string; color: string; soft: string }) {
  return (
    <View style={[styles.tag, { backgroundColor: soft }]}>
      <T v="caption" style={{ color }}>
        {text}
      </T>
    </View>
  );
}

function IconButton({ icon, label, color, disabled, onPress }: { icon: Icon; label: string; color: string; disabled?: boolean; onPress: () => void }) {
  const { c } = useTheme();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      hitSlop={6}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.iconButton, { backgroundColor: c.surfaceAlt, opacity: disabled ? 0.4 : pressed ? 0.6 : 1 }]}
    >
      <Ionicons name={icon} size={18} color={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  heading: { marginTop: 8 },
  card: { gap: 12, padding: 16, borderRadius: radius.lg, borderWidth: 1.5 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { height: 24, paddingHorizontal: 10, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  main: { flex: 1 },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  days: { flexDirection: 'row', gap: 6 },
  day: { flex: 1, alignItems: 'center', gap: 4 },
  dayDot: { alignSelf: 'stretch', height: 30, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
});
