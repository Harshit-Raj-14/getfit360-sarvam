import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { LibraryPlan } from '@/api/dietitianTypes';
import { Button, tap } from '@/components/Button';
import { PageTitle, Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { planFacts } from '@/components/dietitian/LibraryPicker';
import { Card, Empty, ErrorState, InlineError, Loading } from '@/components/ui';
import { useLibrary, useLibraryActions } from '@/hooks/dietitian';
import { useRefreshOnFocus } from '@/hooks/useRefreshOnFocus';
import { confirm } from '@/lib/confirm';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';

/** What this tab shows, so that it is brought up to date when it is come back to. */
const SHOWS = ['dietitian'];

/**
 * The dietitian's plan library: plans she builds once and sends to as many clients as she
 * likes. Each client gets a copy of their own, which she can still adjust for that one person.
 */
export default function PlanLibrary() {
  const { c } = useTheme();
  const library = useLibrary();
  const { remove } = useLibraryActions();
  const [error, setError] = useState<unknown>(null);
  useRefreshOnFocus(SHOWS);
  const { mutate: removePlan } = remove;

  const newPlan = () => router.push('/dietitian/library/edit');

  const onDelete = useCallback(
    async (plan: LibraryPlan) => {
      const yes = await confirm(
        `Delete ${plan.name}?`,
        plan.sentToClients > 0
          ? 'It leaves your library. The copies your clients already have stay with them.'
          : 'It leaves your library. No client has it yet.',
        'Delete',
      );
      if (!yes) return;
      setError(null);
      removePlan(plan.id, { onSuccess: () => toast('Plan deleted'), onError: setError });
    },
    [removePlan],
  );

  const plans = library.data ?? [];

  return (
    <Screen edges={['top', 'left', 'right']} onRefresh={() => library.refetch()} refreshing={library.isRefetching}>
      <PageTitle
        title="Plan library"
        right={
          plans.length > 0 && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="New plan"
              onPress={() => {
                tap();
                newPlan();
              }}
              style={({ pressed }) => [styles.add, { backgroundColor: c.brand, opacity: pressed ? 0.85 : 1 }]}
            >
              <Ionicons name="add" size={17} color={c.onBrand} />
              <T v="label" style={{ color: c.onBrand }}>
                New plan
              </T>
            </Pressable>
          )
        }
      />
      <T v="small" color="textMuted" style={styles.subtitle}>
        Build a plan once, send it to any client.
      </T>

      <InlineError error={error} />

      {library.isPending ? (
        <Loading shape="cards" />
      ) : library.isError ? (
        <ErrorState error={library.error} onRetry={() => library.refetch()} />
      ) : plans.length === 0 ? (
        <Card style={{ marginTop: 8 }}>
          <Empty
            icon="restaurant-outline"
            title="Your plans live here"
            hint="Make the meal plans you use most, with how each food should be cooked. Then send one to a client in two taps, as it is or adjusted for them."
            action={<Button title="Create your first plan" icon="add" onPress={newPlan} style={styles.emptyAction} />}
          />
        </Card>
      ) : (
        plans.map(plan => <LibraryCard key={plan.id} plan={plan} deleting={remove.isPending && remove.variables === plan.id} onDelete={onDelete} />)
      )}
    </Screen>
  );
}

/** One plan of the library: what is in it, how many clients have it, and the way to send it. */
const LibraryCard = React.memo(function LibraryCard({ plan, deleting, onDelete }: { plan: LibraryPlan; deleting: boolean; onDelete: (plan: LibraryPlan) => void }) {
  const { c } = useTheme();
  const facts = planFacts(plan);
  const open = () => router.push({ pathname: '/dietitian/library/[id]', params: { id: plan.id } });

  return (
    <View style={[styles.card, { backgroundColor: c.surface }]}>
      <Pressable accessibilityRole="button" accessibilityLabel={`Open ${plan.name}`} onPress={open} style={({ pressed }) => [styles.top, pressed && { opacity: 0.6 }]}>
        <View style={[styles.icon, { backgroundColor: c.brandSoft }]}>
          <Ionicons name="restaurant-outline" size={20} color={c.brand} />
        </View>
        <View style={{ flex: 1, gap: 2 }}>
          <T v="strong" numberOfLines={2}>
            {plan.name}
          </T>
          <T v="caption" color="textMuted" num>
            {plan.durationDays > 1 ? `${plan.durationDays} days` : 'Same every day'} · {fmt(facts.kcal)} kcal · {fmt(facts.protein)} g protein
            {plan.durationDays > 1 ? ' on day 1' : ''}
          </T>
        </View>
        <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
      </Pressable>

      {!!plan.description && (
        <T v="small" color="textMuted" numberOfLines={2}>
          {plan.description}
        </T>
      )}

      <View style={styles.tags}>
        <Tag icon="people-outline" text={plan.sentToClients === 0 ? 'Not sent yet' : plan.sentToClients === 1 ? 'With 1 client' : `With ${plan.sentToClients} clients`} />
        <Tag icon="nutrition-outline" text={facts.foods === 1 ? '1 food' : `${facts.foods} foods`} />
        {facts.withInstructions > 0 && <Tag icon="flame-outline" text={facts.withInstructions === 1 ? '1 cooking note' : `${facts.withInstructions} cooking notes`} />}
      </View>

      <View style={styles.actions}>
        <Button
          title="Send to clients"
          icon="send"
          small
          onPress={() => router.push({ pathname: '/dietitian/library/send', params: { planId: plan.id } })}
          style={{ flex: 1 }}
        />
        <IconButton icon="create-outline" label={`Edit ${plan.name}`} color={c.brand} onPress={() => router.push({ pathname: '/dietitian/library/edit', params: { planId: plan.id } })} />
        <IconButton icon="trash-outline" label={`Delete ${plan.name}`} color={c.danger} disabled={deleting} onPress={() => onDelete(plan)} />
      </View>
    </View>
  );
});

function Tag({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  const { c } = useTheme();
  return (
    <View style={[styles.tag, { backgroundColor: c.surfaceAlt }]}>
      <Ionicons name={icon} size={13} color={c.textMuted} />
      <T v="caption" color="textMuted">
        {text}
      </T>
    </View>
  );
}

function IconButton({ icon, label, color, disabled, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; color: string; disabled?: boolean; onPress: () => void }) {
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
  subtitle: { marginTop: -8 },
  add: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, height: 38, borderRadius: 19 },
  emptyAction: { alignSelf: 'stretch', marginTop: 8 },
  card: { gap: 12, padding: 16, borderRadius: radius.lg },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  tag: { flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 10, borderRadius: 13 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  iconButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
});
