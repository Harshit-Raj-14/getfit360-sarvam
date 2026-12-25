import { Ionicons } from '@expo/vector-icons';
import { router } from 'expo-router';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import type { MealPlan } from '@/api/types';
import { Button } from '@/components/Button';
import { Screen } from '@/components/Screen';
import { T } from '@/components/T';
import { Card, Empty, ErrorState, Loading } from '@/components/ui';
import { usePlans } from '@/hooks/queries';
import { useTheme } from '@/theme';

export default function Plans() {
  const plans = usePlans();
  const own = plans.data?.filter(p => !p.isTemplate) ?? [];
  const templates = plans.data?.filter(p => p.isTemplate) ?? [];

  return (
    <Screen
      nav="back"
      title="Meal plans"
      footer={<Button title="Create a plan" icon="add" onPress={() => router.push('/plans/new')} />}
    >
      {plans.isPending ? (
        <Loading shape="cards" />
      ) : plans.isError ? (
        <ErrorState error={plans.error} onRetry={() => plans.refetch()} />
      ) : (
        <>
          <T color="textMuted">Activate a plan and its meals appear on Today, ready to log in one tap.</T>

          <T v="h2" style={{ marginTop: 8 }}>
            Your plans
          </T>
          {own.length === 0 ? (
            <Card>
              <Empty icon="calendar-outline" title="No plans of your own yet" hint="Build one from the foods you usually eat, or start with a ready-made plan below." />
            </Card>
          ) : (
            <PlanList plans={own} />
          )}

          {templates.length > 0 && (
            <>
              <T v="h2" style={{ marginTop: 8 }}>
                Ready-made
              </T>
              <PlanList plans={templates} />
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function PlanList({ plans }: { plans: MealPlan[] }) {
  const { c } = useTheme();
  return (
    <Card padded={false}>
      {plans.map((plan, i) => (
        <Pressable
          key={plan.id}
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/plans/[id]', params: { id: plan.id } })}
          style={({ pressed }) => [
            styles.row,
            i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
            pressed && { opacity: 0.6 },
          ]}
        >
          <View style={{ flex: 1, gap: 2 }}>
            <T v="strong">{plan.name}</T>
            {plan.fromDietitian && (
              <T v="caption" color="brand">
                From your dietitian
              </T>
            )}
            {plan.description && (
              <T v="small" color="textMuted" numberOfLines={2}>
                {plan.description}
              </T>
            )}
          </View>
          {plan.isActive && (
            <View style={[styles.badge, { backgroundColor: c.brandSoft }]}>
              <T v="caption" color="brand">
                Active
              </T>
            </View>
          )}
          <Ionicons name="chevron-forward" size={16} color={c.textFaint} />
        </Pressable>
      ))}
    </Card>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 14, minHeight: 64 },
  badge: { paddingHorizontal: 10, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
});
