import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { LibraryPlan } from '@/api/dietitianTypes';
import { Button } from '@/components/Button';
import { Sheet } from '@/components/Sheet';
import { T } from '@/components/T';
import { Empty, ErrorState, InlineError, Loading, ToggleRow } from '@/components/ui';
import { useLibrary, useLibraryActions } from '@/hooks/dietitian';
import { toast } from '@/lib/toast';
import { fmt } from '@/lib/units';
import { radius, useTheme } from '@/theme';

/** What a plan gives on its first day, and how many of its foods carry cooking instructions. */
export function planFacts(plan: LibraryPlan) {
  const items = plan.items ?? [];
  const firstDay = items.filter(i => i.dayIndex === 1);
  return {
    kcal: firstDay.reduce((s, i) => s + i.caloriesKcal, 0),
    protein: firstDay.reduce((s, i) => s + i.proteinG, 0),
    foods: items.length,
    withInstructions: items.filter(i => !!i.cookingInstructions).length,
  };
}

interface Props {
  clientId: string;
  /** The client's first name, for the wording. */
  name: string;
  onClose: () => void;
}

/**
 * The dietitian's plan library, opened for one client: each plan can be sent as it is in one
 * tap, or opened in the editor to adjust for this person first. Used on the client's Plans
 * tab and from the chat.
 */
export function LibraryPicker({ clientId, name, onClose }: Props) {
  const { c } = useTheme();
  const library = useLibrary();
  const { send } = useLibraryActions();
  const [activate, setActivate] = useState(true);
  const plans = library.data ?? [];

  /** Leaves the panel first: a page opened under an open panel would be hidden by it. */
  function go(to: Parameters<typeof router.push>[0]) {
    onClose();
    router.push(to);
  }

  function sendAsIs(plan: LibraryPlan) {
    send.mutate(
      { planId: plan.id, clientIds: [clientId], activate },
      {
        onSuccess: () => {
          toast(activate ? `${name} is now following ${plan.name}` : `${plan.name} sent to ${name}`);
          onClose();
        },
      },
    );
  }

  return (
    <Sheet visible onClose={onClose} title={`Send ${name} a plan`} tall={plans.length > 2}>
      {library.isPending ? (
        <Loading shape="list" />
      ) : library.isError ? (
        <ErrorState error={library.error} onRetry={() => library.refetch()} placed />
      ) : plans.length === 0 ? (
        <Empty
          icon="restaurant-outline"
          title="Your plan library is empty"
          hint={`Plans you keep in your library can be sent to any client in one tap. For now, build one for ${name}.`}
        />
      ) : (
        <>
          <InlineError error={send.error} />
          <ToggleRow title="Start using it today" hint={`It becomes the plan ${name} follows.`} value={activate} onChange={setActivate} last />
          {plans.map(plan => {
            const facts = planFacts(plan);
            const busy = send.isPending && send.variables?.planId === plan.id;
            return (
              <View key={plan.id} style={[styles.plan, { backgroundColor: c.bg }]}>
                <View style={styles.head}>
                  <Ionicons name="restaurant-outline" size={18} color={c.brand} />
                  <View style={{ flex: 1 }}>
                    <T v="strong" numberOfLines={1}>
                      {plan.name}
                    </T>
                    <T v="caption" color="textMuted" num>
                      {plan.durationDays > 1 ? `${plan.durationDays} days` : 'Same every day'} · {fmt(facts.kcal)} kcal
                      {facts.withInstructions > 0 ? ` · ${facts.withInstructions} cooking ${facts.withInstructions === 1 ? 'note' : 'notes'}` : ''}
                    </T>
                  </View>
                </View>
                <View style={styles.actions}>
                  <Button title="Send as it is" icon="send" small loading={busy} disabled={send.isPending && !busy} onPress={() => sendAsIs(plan)} style={{ flex: 1 }} />
                  <Button
                    title={`Adjust for ${name}`}
                    icon="create-outline"
                    variant="secondary"
                    small
                    disabled={send.isPending}
                    onPress={() => go({ pathname: '/dietitian/plan', params: { clientId, fromPlanId: plan.id, name } })}
                    style={{ flex: 1 }}
                  />
                </View>
              </View>
            );
          })}
        </>
      )}
      <Button
        title={`Build a new plan for ${name}`}
        icon="add"
        variant={plans.length === 0 ? 'primary' : 'ghost'}
        onPress={() => go({ pathname: '/dietitian/plan', params: { clientId, name } })}
      />
    </Sheet>
  );
}

const styles = StyleSheet.create({
  plan: { gap: 12, padding: 14, borderRadius: radius.md },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  actions: { flexDirection: 'row', gap: 8 },
});
